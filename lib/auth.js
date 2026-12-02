const jwt = require("jsonwebtoken");
const { cookies } = require("next/headers");

const JWT_SECRET =
  process.env.JWT_SECRET || "securestream_jwt_256bit_secret_key_ggsipu_2026";
const COOKIE_NAME = "ss_token";

function signAuthToken(user) {
  return jwt.sign(
    {
      userId: String(user._id),
      email: user.email,
      username: user.username,
      role: user.role,
    },
    JWT_SECRET,
    { algorithm: "HS256", expiresIn: "24h" }
  );
}

function verifyAuthToken(token) {
  if (!token) return null;
  try {
    return jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    return null;
  }
}

async function getAuthUserFromRequest(req) {
  if (req) {
    const authHeader = req.headers.get("authorization") || req.headers.get("Authorization");
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice(7).trim();
      const decoded = verifyAuthToken(token);
      if (decoded) return { ...decoded, token };
    }
  }
  try {
    const cookieStore = cookies();
    const tokenCookie = cookieStore.get(COOKIE_NAME);
    if (tokenCookie?.value) {
      const decoded = verifyAuthToken(tokenCookie.value);
      if (decoded) return { ...decoded, token: tokenCookie.value };
    }
  } catch {
    // ignore outside request context
  }
  return null;
}

module.exports = {
  JWT_SECRET,
  COOKIE_NAME,
  signAuthToken,
  verifyAuthToken,
  getAuthUserFromRequest,
};
