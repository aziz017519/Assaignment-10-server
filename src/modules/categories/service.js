const { collection, COLLECTIONS } = require("../../config/db");
const AppError = require("../../utils/AppError");

async function getCollection() {
  return collection(COLLECTIONS.CATEGORY);
}

/** All categories, newest first (public). */
async function listCategories() {
  const categories = await getCollection();
  const docs = await categories.find({}, { projection: { _id: 1, name: 1, description: 1, image: 1, icon: 1 } }).sort({ name: 1 }).toArray();
  return docs.map(({ _id, ...rest }) => ({ id: String(_id), ...rest }));
}

async function getCategoryById(id) {
  const categories = await getCollection();
  const doc = await categories.findOne({ _id: new (require("mongodb").ObjectId)(id) });
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return { id: String(_id), ...rest };
}

async function createCategory(data) {
  const categories = await getCollection();
  const existing = await categories.findOne({ name: data.name });
  if (existing) throw new AppError(`Category "${data.name}" already exists`, 409);

  const doc = { ...data, createdAt: new Date(), updatedAt: new Date() };
  const result = await categories.insertOne(doc);
  const { _id, ...rest } = doc;
  return { id: String(result.insertedId), ...rest };
}

async function updateCategory(id, data) {
  const categories = await getCollection();
  const { ObjectId } = require("mongodb");

  if (data.name) {
    const clash = await categories.findOne({ name: data.name, _id: { $ne: new ObjectId(id) } });
    if (clash) throw new AppError(`Category "${data.name}" already exists`, 409);
  }

  const result = await categories.findOneAndUpdate(
    { _id: new ObjectId(id) },
    { $set: { ...data, updatedAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!result) throw new AppError("Category not found", 404);
  const { _id, ...rest } = result;
  return { id: String(_id), ...rest };
}

async function deleteCategory(id) {
  const categories = await getCollection();
  const packages = await collection(COLLECTIONS.PACKAGE);

  const inUse = await packages.countDocuments({ categoryId: id, deleted: { $ne: true } });
  if (inUse > 0) {
    throw new AppError(`Cannot delete: ${inUse} package(s) still use this category`, 409);
  }

  const { ObjectId } = require("mongodb");
  const result = await categories.findOneAndDelete({ _id: new ObjectId(id) });
  if (!result) throw new AppError("Category not found", 404);
  return result;
}

module.exports = {
  listCategories,
  getCategoryById,
  createCategory,
  updateCategory,
  deleteCategory,
};
