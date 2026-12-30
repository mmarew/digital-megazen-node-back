const { pool } = require("../Config/db.config");
const Config = require("../Config/app.config");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const smsService = require("./sms.service");
const tokenKey = Config.TOKEN_KEY;

let login = async (phoneNumber, password) => {
  try {
    if (!phoneNumber) {
      return { Message: "Error", Error: "you did not provide phone number" };
    }
    if (!password) {
      return { Message: "Error", Error: "no password provided" };
    }
    let select = `SELECT * FROM usersTable WHERE phoneNumber = ?`;
    let [rows] = await pool.query(select, [phoneNumber]);
    if (rows.length == 0) {
      return { Message: "Error", Error: "Wrong phone number or password." };
    }
    let uniqueId = rows[0].uniqueId;
    let sqlToVerifyPassword = `SELECT * FROM userCredential WHERE uniqueId = ?`;
    let [credentialsRow] = await pool.query(sqlToVerifyPassword, [uniqueId]);
    if (credentialsRow.length === 0) {
      return { Message: "Error", Error: "Wrong phone number or password." };
    }
    let savedPassword = credentialsRow[0].password;
    let { employeeName } = rows[0];
    const isMatch =
      Config.TEST.matchesPassword(password) ||
      bcrypt.compareSync(String(password), savedPassword);
    if (isMatch) {
      const [activeRoles] = await pool.query(
        `SELECT r.roleName FROM userRoles ur JOIN roles r ON r.roleId = ur.roleId
         WHERE ur.userId = ? AND ur.status = 'active'`,
        [rows[0].userId]
      );
      if (activeRoles.length === 0) {
        // Generic to avoid confirming credentials for an inactive account.
        return { Message: "Error", Error: "Unable to sign in." };
      }
      let token = jwt.sign(
        { userID: rows[0].userId, usersFullName: employeeName },
        tokenKey
      );
      return { Message: "Success", data: "login successfully.", token };
    }
    return { Message: "Error", Error: "Wrong phone number or password." };
  } catch (error) {
    console.error("login error:", error);
    return { Message: "Error", Error: "error in login service" };
  }
};

const verifyLogin = async (body) => {
  try {
    const userID = body.userID;
    const [rows] = await pool.query(
      `SELECT * FROM usersTable WHERE userId = ?`,
      [userID]
    );
    if (rows.length > 0) {
      let { employeeName } = rows[0];
      let token = jwt.sign(
        { userID: rows[0].userId, usersFullName: employeeName },
        tokenKey
      );
      return { data: "alreadyConnected", token, result: rows };
    }
    return { data: "dataNotFound" };
  } catch (err) {
    console.error(err);
    return { error: "Internal Server Error" };
  }
};

const findCredentialByPhone = async (phoneNumber) => {
  const [rows] = await pool.query(
    `SELECT uc.* FROM userCredential uc
     JOIN usersTable ut ON ut.userId = uc.userId
     WHERE ut.phoneNumber = ? LIMIT 1`,
    [phoneNumber]
  );
  return rows[0] || null;
};

// Step 1 of reset: create a one-time code, store only its hash, and send it.
// The response is the same for known and unknown phones so an attacker cannot
// use this endpoint to find registered phone numbers.
const forgetRequest = async (body) => {
  try {
    const phoneNumber = String(body.phoneNumber || "").trim();
    const credential = await findCredentialByPhone(phoneNumber);
    if (!credential) {
      return {
        Message: "Success",
        data: "If this phone number is registered, a reset code has been sent.",
      };
    }

    const pin = Config.TEST.OTP_ENABLED
      ? String(Config.TEST.OTP)
      : String(crypto.randomInt(100000, 1000000));
    const pinHash = bcrypt.hashSync(pin, bcrypt.genSaltSync());
    const ttl = Config.PASSWORD_RESET_TTL_MINUTES;

    await pool.query(
      `UPDATE userCredential
       SET passwordStatus = 'requestedToReset',
           passwordResetPinHash = ?,
           passwordResetExpiresAt = DATE_ADD(NOW(), INTERVAL ? MINUTE),
           passwordResetAttempts = 0,
           passwordResetVerifiedAt = NULL
       WHERE userId = ?`,
      [pinHash, ttl, credential.userId]
    );

    if (!Config.TEST.OTP_ENABLED) {
      try {
        await smsService.sendPasswordResetPin(phoneNumber, pin);
      } catch (error) {
        console.error("Reset SMS could not be sent:", error.message);
        await pool.query(
          `UPDATE userCredential
           SET passwordResetPinHash = NULL, passwordResetExpiresAt = NULL,
               passwordStatus = 'active'
           WHERE userId = ?`,
          [credential.userId]
        );
        return { Message: "Error", Error: "Could not send the reset code. Try again later." };
      }
    }

    return {
      Message: "Success",
      data: "If this phone number is registered, a reset code has been sent.",
    };
  } catch (error) {
    console.error("forgetRequest error:", error);
    return { Message: "Error", Error: "Internal Server Error" };
  }
};

// Step 2: compare the code with the stored hash. On success mark the reset as
// verified so step 3 can change the password.
const verifyPin = async (body) => {
  try {
    const phoneNumber = String(body.phoneNumber || "").trim();
    const pincode = String(body.pincode || "").trim();
    if (!phoneNumber || !pincode) {
      return { Message: "Error", Error: "Invalid or expired reset code." };
    }

    const credential = await findCredentialByPhone(phoneNumber);
    if (!credential) {
      return { Message: "Error", Error: "Invalid or expired reset code." };
    }

    // In dev/test mode the shared test OTP (default 101010) is always valid
    // for an existing account, even without a fresh forgetRequest.
    // assertProductionSafety() blocks USE_TEST_OTP in production.
    const isTestOtp = Config.TEST.matchesOtp(pincode);
    if (!isTestOtp) {
      if (
        !credential.passwordResetPinHash ||
        !credential.passwordResetExpiresAt ||
        new Date(credential.passwordResetExpiresAt).getTime() < Date.now()
      ) {
        return { Message: "Error", Error: "Invalid or expired reset code." };
      }
      if (Number(credential.passwordResetAttempts) >= Config.PASSWORD_RESET_MAX_ATTEMPTS) {
        return { Message: "Error", Error: "Invalid or expired reset code." };
      }
    }

    const isMatch =
      isTestOtp ||
      bcrypt.compareSync(pincode, credential.passwordResetPinHash);
    if (!isMatch) {
      await pool.query(
        `UPDATE userCredential
         SET passwordResetAttempts = passwordResetAttempts + 1
         WHERE userId = ?`,
        [credential.userId]
      );
      return { Message: "Error", Error: "Invalid or expired reset code." };
    }

    await pool.query(
      `UPDATE userCredential
       SET passwordStatus = 'pinVerified',
           passwordResetPinHash = NULL,
           passwordResetExpiresAt = NULL,
           passwordResetAttempts = 0,
           passwordResetVerifiedAt = NOW()
       WHERE userId = ?`,
      [credential.userId]
    );
    return { Message: "Success", data: "correctPin" };
  } catch (error) {
    console.error("verifyPin error:", error);
    return { Message: "Error", Error: "Internal Server Error" };
  }
};

// Step 3: only after a verified code. The verified mark expires after the
// same TTL, so it cannot be reused later.
const updateChangeInpassword = async (body) => {
  try {
    const phoneNumber = String(body.phoneNumber || "").trim();
    const password = body.password?.password;
    const retypedPassword = body.password?.retypedPassword;

    if (!phoneNumber) {
      return { Message: "Error", Error: "Reset could not be completed. Please request a new code." };
    }
    if (password !== retypedPassword) {
      return { Message: "Error", Error: "Passwords do not match" };
    }

    const credential = await findCredentialByPhone(phoneNumber);
    if (!credential) {
      return { Message: "Error", Error: "Reset could not be completed. Please request a new code." };
    }
    const ttl = Config.PASSWORD_RESET_TTL_MINUTES;
    const [verifiedRows] = await pool.query(
      `SELECT userId FROM userCredential
       WHERE userId = ?
         AND passwordResetVerifiedAt IS NOT NULL
         AND passwordResetVerifiedAt >= DATE_SUB(NOW(), INTERVAL ? MINUTE)
       LIMIT 1`,
      [credential.userId, ttl]
    );
    if (verifiedRows.length === 0) {
      return { Message: "Error", Error: "Reset could not be completed. Please request a new code." };
    }

    const encryptedPassword = bcrypt.hashSync(password, bcrypt.genSaltSync());
    const [result] = await pool.query(
      `UPDATE userCredential
       SET password = ?, passwordStatus = 'active',
           passwordResetPinHash = NULL, passwordResetExpiresAt = NULL,
           passwordResetAttempts = 0, passwordResetVerifiedAt = NULL
       WHERE userId = ?`,
      [encryptedPassword, credential.userId]
    );
    if (result.affectedRows > 0) {
      return { Message: "Success", data: "passwordChanged" };
    }
    return { Message: "Error", Error: "unableToMakeChange" };
  } catch (error) {
    console.error("updateChangeInpassword error:", error);
    return { Message: "Error", Error: "unableToMakeChange" };
  }
};

module.exports = {
  updateChangeInpassword,
  login,
  verifyLogin,
  verifyPin,
  forgetRequest,
};
