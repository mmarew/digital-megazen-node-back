const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const Config = require("../Config/app.config");

// Use UPLOAD_DIR (shared disk) so all Node processes save files in one place.
const uploadsDir = Config.UPLOAD_DIR;
fs.mkdirSync(uploadsDir, { recursive: true });

const allowedUploads = [
  { mime: "application/pdf", ext: ".pdf" },
  { mime: "image/jpeg", ext: ".jpg" },
  { mime: "image/jpeg", ext: ".jpeg" },
  { mime: "image/png", ext: ".png" },
  { mime: "image/gif", ext: ".gif" },
  { mime: "application/msword", ext: ".doc" },
  {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ext: ".docx",
  },
  { mime: "video/mp4", ext: ".mp4" },
  { mime: "video/x-msvideo", ext: ".avi" },
  { mime: "audio/mpeg", ext: ".mp3" },
  { mime: "audio/wav", ext: ".wav" },
];

const allowedExt = new Set(allowedUploads.map((r) => r.ext));
const allowedMime = new Set(allowedUploads.map((r) => r.mime));

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname || "").toLowerCase();
  const mime = String(file.mimetype || "").toLowerCase();
  const exact = allowedUploads.some((r) => r.mime === mime && r.ext === ext);
  if (exact && allowedExt.has(ext) && allowedMime.has(mime)) {
    return cb(null, true);
  }
  cb(
    new Error(
      "Invalid file type. Only PDF, images, Word documents, videos, and audio files are allowed."
    )
  );
};

const storage = multer.diskStorage({
  destination: uploadsDir,
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
  },
});

module.exports = upload;
module.exports.uploadsDir = uploadsDir;

