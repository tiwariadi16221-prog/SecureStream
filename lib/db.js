const mongoose = require("mongoose");

const MONGODB_URI = process.env.MONGODB_URI;
const MONGODB_DB = process.env.MONGODB_DB || "securestream_db";

if (!MONGODB_URI) {
  throw new Error("MONGODB_URI environment variable is required (configure it in .env.local).");
}

// Guardrail: never allow accidental writes to existing databases in the shared cluster
const PROTECTED_DBS = new Set(["test", "bookleaf_portal", "sample_mflix", "admin", "local"]);
if (PROTECTED_DBS.has(MONGODB_DB)) {
  throw new Error(`Refusing to connect to protected database: ${MONGODB_DB}`);
}

let cached = global.__secureStreamMongoose;
if (!cached) {
  cached = global.__secureStreamMongoose = { conn: null, promise: null };
}

async function connectDB() {
  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  if (!cached.promise) {
    cached.promise = mongoose
      .connect(MONGODB_URI, {
        dbName: MONGODB_DB,
        bufferCommands: false,
        maxPoolSize: 10,
      })
      .then((m) => m);
  }

  try {
    cached.conn = await cached.promise;
  } catch (err) {
    cached.promise = null;
    throw err;
  }

  return cached.conn;
}

module.exports = { connectDB, MONGODB_DB };
