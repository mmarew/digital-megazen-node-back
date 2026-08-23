const { Joi, id, amount, date } = require("./shared.schema");

const searchExpByName = Joi.object({
  expName: Joi.string().trim().min(1).max(200).required(),
  businessId: id().required(),
});

const getExpencesLists = Joi.object({
  businessId: id().required(),
});

const deleteExpenceItem = Joi.object({
  costsId: id().required(),
  businessId: id().required(),
  userPassword: Joi.string().max(72).required(),
});

const getExpTransactions = Joi.object({
  businessId: id().required(),
  searchTarget: Joi.string().trim().max(60),
  fromDate: date(),
  toDate: date(),
  expencesId: id(),
});

const AddExpencesItems = Joi.object({
  Costname: Joi.string().trim().min(1).max(200).required(),
  registrationDate: date().required(),
  businessId: id().required(),
});

const registerExpenseTransaction = Joi.object({
  costsId: id().required(),
  expAmount: amount().required(),
  expDescription: Joi.string().trim().min(1).max(500).required(),
  expDate: date().required(),
  businessId: id().required(),
});

const updateMyExpensesList = Joi.object({
  businessId: id().required(),
  costDescription: Joi.string().trim().min(1).max(500).required(),
  costAmount: amount().required(),
  expenseId: id().required(),
});

const updateExpencesItem = Joi.object({
  businessId: id().required(),
  costName: Joi.string().trim().min(1).max(200).required(),
  costsId: id().required(),
});

const deleteExpenceTransaction = Joi.object({
  businessId: id().required(),
  expenseId: id().required(),
  userPassword: Joi.string().max(72).required(),
});

module.exports = {
  searchExpByName,
  getExpencesLists,
  deleteExpenceItem,
  getExpTransactions,
  AddExpencesItems,
  registerExpenseTransaction,
  updateMyExpensesList,
  updateExpencesItem,
  deleteExpenceTransaction,
};
