const service = require("./service");
const { ok } = require("../../utils/responses");

exports.list = async (req, res, next) => {
  try {
    const data = await service.listCategories();
    return ok(res, data, "Categories fetched");
  } catch (err) {
    return next(err);
  }
};

exports.getById = async (req, res, next) => {
  try {
    const data = await service.getCategoryById(req.params.id);
    return ok(res, data, "Category fetched");
  } catch (err) {
    return next(err);
  }
};

exports.create = async (req, res, next) => {
  try {
    const data = await service.createCategory(req.body);
    return ok(res, data, "Category created", 201);
  } catch (err) {
    return next(err);
  }
};

exports.update = async (req, res, next) => {
  try {
    const data = await service.updateCategory(req.params.id, req.body);
    return ok(res, data, "Category updated");
  } catch (err) {
    return next(err);
  }
};

exports.remove = async (req, res, next) => {
  try {
    await service.deleteCategory(req.params.id);
    return ok(res, null, "Category deleted");
  } catch (err) {
    return next(err);
  }
};
