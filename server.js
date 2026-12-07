const express = require("express");
const cors = require("cors");
const path = require("path");
const crypto = require("crypto");
const { promisify } = require("util");
const { Pool } = require("pg");
const { JWT } = require("google-auth-library");

const scrypt = promisify(crypto.scrypt);
const app = express();
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 8,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});
const PORT = Number(process.env.PORT || 8080);
const SESSION_DAYS = 30;
const loginAttempts = new Map();
const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(cors({ origin: true, methods: ["GET", "POST", "OPTIONS"], allowedHeaders: ["Content-Type", "Authorization"] }));
app.use(express.json({ limit: "4mb" }));

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scrypt(String(password), salt, 64);
  return "scrypt$" + salt.toString("hex") + "$" + derived.toString("hex");
}

async function verifyPassword(password, stored) {
  try {
    const parts = String(stored || "").split("$");
    if (parts.length !== 3 || parts[0] !== "scrypt") return false;
    const expected = Buffer.from(parts[2], "hex");
    const actual = await scrypt(String(password), Buffer.from(parts[1], "hex"), expected.length);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch (_) {
    return false;
  }
}

function cleanState(source, isAdmin) {
  const state = source && typeof source === "object" ? source : {};
  return {
    players: (Array.isArray(state.players) ? state.players : []).map((player) => {
      const { pass, password, passwordHash, ...safe } = player || {};
      if (!isAdmin) delete safe.login;
      return safe;
    }),
    events: Array.isArray(state.events) ? state.events : [],
    lineup: state.lineup && typeof state.lineup === "object" ? state.lineup : {},
    pushLog: Array.isArray(state.pushLog) ? state.pushLog.slice(0, 100) : [],
    gameScores: state.gameScores && typeof state.gameScores === "object" ? state.gameScores : { juggle: {}, spike: {} }
  };
}

function authRequired(req, res, next) {
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return res.status(401).json({ ok: false, error: "unauthorized" });

  pool.query(
    "SELECT s.user_id, u.role, u.player_id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>NOW() AND u.active=true",
    [sha256(token)]
  ).then(({ rows }) => {
    if (!rows.length) return res.status(401).json({ ok: false, error: "session_expired" });
    req.user = rows[0];
    next();
  }).catch((error) => {
    console.error("Authentication lookup failed:", error.message);
    res.status(503).json({ ok: false, error: "database_unavailable" });
  });
}

function adminRequired(req, res, next) {
  if (!req.user || req.user.role !== "admin") return res.status(403).json({ ok: false, error: "admin_only" });
  next();
}

async function ensureSchema() {
  const statements = [
    "CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK (role IN ('admin','player')), player_id TEXT UNIQUE, login TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
    "CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
    "CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at)",
    "CREATE TABLE IF NOT EXISTS team_state (id INTEGER PRIMARY KEY CHECK (id=1), payload JSONB NOT NULL, updated_at BIGINT NOT NULL DEFAULT 0)",
    "CREATE TABLE IF NOT EXISTS push_tokens (token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
    "INSERT INTO team_state(id,payload,updated_at) VALUES(1,'{\"players\":[],\"events\":[],\"lineup\":{\"z1\":\"\",\"z2\":\"\",\"z3\":\"\",\"z4\":\"\",\"z5\":\"\",\"z6\":\"\",\"libero\":\"\"},\"pushLog\":[],\"gameScores\":{\"juggle\":{},\"spike\":{}}}'::jsonb,0) ON CONFLICT(id) DO NOTHING"
  ];
  await pool.query(statements.join(";"));

  const adminLogin = String(process.env.ADMIN_LOGIN || "admin").trim().toLowerCase();
  const adminPassword = String(process.env.ADMIN_PASSWORD || "");
  if (adminPassword.length < 14) throw new Error("ADMIN_PASSWORD must contain at least 14 characters.");

  const existing = await pool.query("SELECT id FROM users WHERE role='admin' LIMIT 1");
  if (!existing.rows.length) {
    await pool.query(
      "INSERT INTO users(id,role,login,password_hash) VALUES($1,'admin',$2,$3)",
      ["admin", adminLogin, await hashPassword(adminPassword)]
    );
    console.log("Initial administrator account created.");
  }
}

async function syncPlayerAccounts(client, players) {
  const activeIds = [];
  for (const player of players) {
    const playerId = String(player.id || "").slice(0, 100);
    const login = String(player.login || "").trim().toLowerCase().slice(0, 80);
    const password = String(player.pass || "").trim();
    if (!playerId || !login) continue;
    activeIds.push(playerId);

    if (password && password !== "••••••" && !password.includes("захищено")) {
      const passwordHash = await hashPassword(password);
      await client.query(
        "INSERT INTO users(id,role,player_id,login,password_hash,active) VALUES($1,'player',$2,$3,$4,true) ON CONFLICT(player_id) DO UPDATE SET login=EXCLUDED.login,password_hash=EXCLUDED.password_hash,active=true",
        ["player-" + playerId, playerId, login, passwordHash]
      );
    } else {
      await client.query(
        "UPDATE users SET login=$1,active=true WHERE role='player' AND player_id=$2",
        [login, playerId]
      );
    }
  }
  await client.query(
    "UPDATE users SET active=false WHERE role='player' AND NOT(player_id=ANY($1::text[]))",
    [activeIds]
  );
}

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true, service: "vk-mlyn-api", database: "connected" });
  } catch (_) {
    res.status(503).json({ ok: false, service: "vk-mlyn-api", database: "unavailable" });
  }
});

app.post("/auth/login", async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const previous = loginAttempts.get(ip) || [];
  const recent = previous.filter((time) => now - time < 15 * 60 * 1000);
  if (recent.length >= 10) return res.status(429).json({ ok: false, error: "too_many_attempts" });
  recent.push(now);
  loginAttempts.set(ip, recent);

  const login = String(req.body && req.body.login || "").trim().toLowerCase().slice(0, 80);
  const password = String(req.body && req.body.pass || "").slice(0, 256);
  const role = req.body && req.body.role === "admin" ? "admin" : "player";
  if (!login || !password) return res.status(400).json({ ok: false, error: "missing_credentials" });

  try {
    const result = await pool.query(
      "SELECT id,role,player_id,password_hash FROM users WHERE login=$1 AND role=$2 AND active=true",
      [login, role]
    );
    if (!result.rows.length || !(await verifyPassword(password, result.rows[0].password_hash))) {
      return res.status(401).json({ ok: false, error: "invalid_credentials" });
    }

    const user = result.rows[0];
    if (user.role === "player" && !user.player_id) return res.status(403).json({ ok: false, error: "player_not_linked" });

    const token = crypto.randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000);
    await pool.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)", [sha256(token), user.id, expiresAt]);
    await pool.query("DELETE FROM sessions WHERE expires_at<NOW()");
    res.json({ ok: true, token, expiresAt: expiresAt.toISOString(), user: { role: user.role, playerId: user.player_id } });
  } catch (error) {
    console.error("Login failed:", error.message);
    res.status(503).json({ ok: false, error: "database_unavailable" });
  }
});

app.post("/auth/logout", authRequired, async (req, res) => {
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
  try {
    await pool.query("DELETE FROM sessions WHERE token_hash=$1", [sha256(token)]);
    res.json({ ok: true });
  } catch (error) {
    console.error("Logout failed:", error.message);
    res.status(500).json({ ok: false, error: "logout_failed" });
  }
});

app.get("/state", authRequired, async (req, res) => {
  try {
    const result = await pool.query("SELECT payload,updated_at FROM team_state WHERE id=1");
    const row = result.rows[0];
    res.json({
      ok: true,
      state: cleanState(row && row.payload, req.user.role === "admin"),
      updatedAt: Number(row && row.updated_at || 0)
    });
  } catch (error) {
    console.error("State read failed:", error.message);
    res.status(503).json({ ok: false, error: "database_unavailable" });
  }
});

app.post("/state", authRequired, async (req, res) => {
  const incoming = req.body && typeof req.body === "object" ? req.body : {};
  const updatedAt = Date.now();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const current = await client.query("SELECT payload FROM team_state WHERE id=1 FOR UPDATE");
    let next = current.rows[0] && current.rows[0].payload || {
      players: [], events: [], lineup: {}, pushLog: [], gameScores: { juggle: {}, spike: {} }
    };

    if (req.user.role === "admin") {
      const players = Array.isArray(incoming.players) ? incoming.players.slice(0, 100) : next.players;
      await syncPlayerAccounts(client, players);
      next = cleanState(incoming, true);
      next.players = players.map((player) => {
        const { pass, password, passwordHash, ...safe } = player || {};
        return safe;
      });
    } else {
      const playerId = req.user.player_id;
      if (!playerId) {
        await client.query("ROLLBACK");
        return res.status(403).json({ ok: false, error: "player_not_linked" });
      }
      const proposedEvents = Array.isArray(incoming.events) ? incoming.events : [];
      const eventMap = new Map(proposedEvents.map((event) => [String(event.id), event]));

      next.events = (Array.isArray(next.events) ? next.events : []).map((event) => {
        const proposed = eventMap.get(String(event.id));
        const status = proposed && proposed.votes && proposed.votes[playerId] && proposed.votes[playerId].status;
        if (!["yes", "maybe", "no"].includes(status)) return event;
        return { ...event, votes: { ...(event.votes || {}), [playerId]: { status, updatedAt } } };
      });

      const proposedPlayer = (Array.isArray(incoming.players) ? incoming.players : []).find((player) => player.id === playerId);
      if (proposedPlayer && typeof proposedPlayer.photo === "string" && proposedPlayer.photo.length <= 450000) {
        next.players = (Array.isArray(next.players) ? next.players : []).map((player) =>
          player.id === playerId ? { ...player, photo: proposedPlayer.photo } : player
        );
      }

      for (const mode of ["juggle", "spike"]) {
        const score = Number(incoming.gameScores && incoming.gameScores[mode] && incoming.gameScores[mode][playerId]);
        if (Number.isFinite(score) && score >= 0) {
          next.gameScores = next.gameScores || { juggle: {}, spike: {} };
          next.gameScores[mode] = next.gameScores[mode] || {};
          next.gameScores[mode][playerId] = Math.max(Number(next.gameScores[mode][playerId] || 0), score);
        }
      }
    }

    await client.query("UPDATE team_state SET payload=$1::jsonb,updated_at=$2 WHERE id=1", [JSON.stringify(next), updatedAt]);
    await client.query("COMMIT");
    res.json({ ok: true, updatedAt });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("State write failed:", error.message);
    if (error.code === "23505") return res.status(409).json({ ok: false, error: "login_already_used" });
    res.status(500).json({ ok: false, error: "state_write_failed" });
  } finally {
    client.release();
  }
});

app.post("/push/register", authRequired, async (req, res) => {
  const token = String(req.body && req.body.token || "").trim();
  if (!token || token.length > 4096) return res.status(400).json({ ok: false, error: "invalid_token" });
  try {
    await pool.query(
      "INSERT INTO push_tokens(token,user_id,updated_at) VALUES($1,$2,NOW()) ON CONFLICT(token) DO UPDATE SET user_id=EXCLUDED.user_id,updated_at=NOW()",
      [token, req.user.user_id]
    );
    res.json({ ok: true });
  } catch (error) {
    console.error("Push token registration failed:", error.message);
    res.status(500).json({ ok: false, error: "push_register_failed" });
  }
});

app.post("/push/send", authRequired, adminRequired, async (req, res) => {
  const projectId = process.env.FCM_PROJECT_ID;
  const clientEmail = process.env.FCM_CLIENT_EMAIL;
  const privateKey = String(process.env.FCM_PRIVATE_KEY || "").replaceAll("\\n", "\n");
  if (!projectId || !clientEmail || !privateKey) {
    return res.status(503).json({ ok: false, error: "firebase_not_configured" });
  }
  const title = String(req.body && req.body.title || "ВК «Млин»").slice(0, 120);
  const body = String(req.body && req.body.body || "").slice(0, 500);

  try {
    const jwt = new JWT({
      email: clientEmail,
      key: privateKey,
      scopes: ["https://www.googleapis.com/auth/firebase.messaging"]
    });
    const accessResult = await jwt.getAccessToken();
    const accessToken = typeof accessResult === "string" ? accessResult : accessResult && accessResult.token;
    if (!accessToken) throw new Error("Firebase OAuth access token was not returned.");
    const tokens = await pool.query("SELECT token FROM push_tokens");
    let sent = 0;
    let failed = 0;

    for (const row of tokens.rows) {
      try {
        const response = await fetch("https://fcm.googleapis.com/v1/projects/" + projectId + "/messages:send", {
          method: "POST",
          headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
          body: JSON.stringify({ message: { token: row.token, notification: { title, body }, android: { priority: "HIGH" } } })
        });
        if (response.ok) sent++;
        else failed++;
      } catch (_) {
        failed++;
      }
    }
    res.json({ ok: true, sent, failed, total: tokens.rows.length });
  } catch (error) {
    console.error("Push send failed:", error.message);
    res.status(502).json({ ok: false, error: "firebase_send_failed" });
  }
});

app.use(express.static(path.join(__dirname, "www"), { index: false, maxAge: "1h" }));
app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "www", "index.html")));

async function start() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  for (let attempt = 1; attempt <= 12; attempt++) {
    try {
      await ensureSchema();
      app.listen(PORT, "0.0.0.0", () => console.log("VK Mlyn API listening on " + PORT));
      return;
    } catch (error) {
      console.error("Database startup " + attempt + "/12 failed:", error.message);
      if (attempt === 12) throw error;
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}

start().catch((error) => {
  console.error("Fatal startup error:", error.message);
  process.exit(1);
});
