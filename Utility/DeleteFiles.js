const fs = require("fs");
const path = require("path");
const Config = require("../Config/app.config");

const uploadsDir = Config.UPLOAD_DIR;

// Delete a file inside uploads/ only. Caller-controlled names must not escape.
let deleteFiles = (filename) => {
  if (!filename || typeof filename !== "string") return;
  const safeName = path.basename(filename);
  const filePath = path.resolve(uploadsDir, safeName);
  if (!filePath.startsWith(uploadsDir + path.sep)) {
    console.error("[deleteFiles] blocked path escape attempt");
    return;
  }

  fs.unlink(filePath, (err) => {
    if (err && err.code !== "ENOENT") {
      console.error("[deleteFiles] failed", { code: err.code });
    }
  });
};
module.exports = { deleteFiles };

