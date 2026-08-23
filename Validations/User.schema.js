const { Joi, id } = require("./shared.schema");

const registerUser = Joi.object({
  fullName: Joi.string().trim().min(2).max(600).required(),
  registerPhone: Joi.string().trim().min(7).max(20).required(),
  registerPassword: Joi.string().min(4).max(72).required(),
});

const getMyProfile = Joi.object({});

const deleteUsers = Joi.object({
  userPassword: Joi.string().max(72).required(),
});

const updateUsers = Joi.object({
  fullName: Joi.string().trim().max(600),
  phoneNumber: Joi.string().trim().max(200),
  oldPassword: Joi.string().max(72),
  newPassword: Joi.string().allow("noChangeOnPassword").max(72).required(),
  userID: id(),
});

module.exports = {
  registerUser,
  getMyProfile,
  deleteUsers,
  updateUsers,
};
