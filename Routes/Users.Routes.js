const bcrypt = require("bcryptjs");
const { pool } = require("../Config/db.config");
const {
  RegisterUsersController,
  getMyProfile,
  deleteUsers,
} = require("../Controllers/Users.Controller");
const { authMiddleware, authMiddleware2 } = require("../middleware/Auth");
const { validator } = require("../middleware/Validator");
const {
  registerUser,
  getMyProfile: getMyProfileSchema,
  deleteUsers: deleteUsersSchema,
  updateUsers: updateUsersSchema,
} = require("../Validations/User.schema");
let Router = require("express").Router();
const path = "/";

Router.post(
  path + "deleteUsers/",
  authMiddleware,
  authMiddleware2,
  validator(deleteUsersSchema),
  deleteUsers
);

Router.post(path + "RegisterUsers/", validator(registerUser), RegisterUsersController);

Router.post(path + "getMyProfile/", authMiddleware, validator(getMyProfileSchema), getMyProfile);

Router.post(
  path + "updateUsers",
  authMiddleware,
  authMiddleware2,
  validator(updateUsersSchema),
  async (req, res) => {
    const conn = await pool.getConnection();
    try {
      const { fullName, phoneNumber, newPassword, userID } = req.body;
      await conn.beginTransaction();

      const [existing] = await conn.query(
        `SELECT userId FROM usersTable WHERE phoneNumber = ? AND userId <> ? LIMIT 1`,
        [phoneNumber, userID]
      );
      if (existing.length > 0) {
        await conn.rollback();
        // Generic response to avoid account/phone enumeration.
        return res.status(400).json({ Message: "Error", Error: "Profile update could not be completed." });
      }

      await conn.query(
        `UPDATE usersTable SET phoneNumber = ?, employeeName = ? WHERE userId = ?`,
        [phoneNumber, fullName, userID]
      );

      if (newPassword !== "noChangeOnPassword") {
        const encrypted = bcrypt.hashSync(newPassword, bcrypt.genSaltSync());
        await conn.query(
          `UPDATE userCredential SET password = ? WHERE userId = ?`,
          [encrypted, userID]
        );
      }
      await conn.commit();
      return res.json({ data: "your data is updated" });
    } catch (error) {
      await conn.rollback();
      console.error("updateUsers error:", error);
      return res.status(500).json({ data: "error 06.1" });
    } finally {
      conn.release();
    }
  }
);

module.exports = Router;
