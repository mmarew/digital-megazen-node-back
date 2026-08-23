const { Joi, id, date } = require("./shared.schema");

const login = Joi.object({
  phoneNumber: Joi.string().trim().min(4).max(50).required().messages({
    "any.required": "you did not provide phone number",
    "string.empty": "you did not provide phone number",
  }),
  Password: Joi.string().min(4).max(72).required().messages({
    "any.required": "password is required",
    "string.empty": "password is required",
  }),
});

const verifyLogin = Joi.object({});

const requestPasswordReset = Joi.object({});

const verifyPin = Joi.object({
  phoneNumber: Joi.string().trim().min(4).max(50).required(),
  pincode: Joi.alternatives()
    .try(
      Joi.string().trim().regex(/^\d{1,6}$/),
      Joi.number().integer().min(0).max(999999),
    )
    .required()
    .messages({
      "alternatives.match": "pincode must be a 1-6 digit number",
    }),
  forgetUniqueId: Joi.string().uuid().max(90),
});

const forgetRequest = Joi.object({
  phoneNumber: Joi.string().trim().min(4).max(50).required(),
});

const updateChangeInpassword = Joi.object({
  password: Joi.object({
    password: Joi.string().min(4).max(72).required(),
    retypedPassword: Joi.any().valid(Joi.ref("password")).required().messages({
      "any.only": "retypedPassword must match password",
    }),
  })
    .required()
    .unknown(true),
  forgetUniqueId: Joi.string().uuid().max(90).required(),
});

module.exports = {
  login,
  verifyLogin,
  requestPasswordReset,
  verifyPin,
  forgetRequest,
  updateChangeInpassword,
};
