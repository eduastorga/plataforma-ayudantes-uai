// server.js
const express = require("express");
const cors = require("cors");
const path = require("path");
const sqlite3 = require("sqlite3").verbose();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const db = new sqlite3.Database(path.join(__dirname, "data.db"));

// ===== 1) ESQUEMA + SEMILLAS =====
db.serialize(() => {
  // Crear tablas
  db.run(`CREATE TABLE IF NOT EXISTS ayudantes(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre TEXT NOT NULL,
    correoUAI TEXT NOT NULL,
    ramos TEXT NOT NULL,           -- CSV: "Calculo,Programacion"
    valor_hora INTEGER NOT NULL,
    disponibilidad TEXT            -- ej: "Lun-Vie 9-18"
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS alumnos(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre TEXT NOT NULL,
    correoUAI TEXT NOT NULL
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS clases(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    alumno_id INTEGER NOT NULL,
    ayudante_id INTEGER NOT NULL,
    ramo TEXT NOT NULL,
    fecha TEXT NOT NULL,           -- ISO: "2025-10-21"
    hora TEXT NOT NULL,            -- "10:00"
    estado TEXT NOT NULL,          -- "pendiente" | "confirmada" | "realizada"
    FOREIGN KEY(alumno_id) REFERENCES alumnos(id),
    FOREIGN KEY(ayudante_id) REFERENCES ayudantes(id)
  )`);

  // Semillas iniciales (solo si la base está vacía)
  db.get(`SELECT COUNT(*) as c FROM ayudantes`, (err, row) => {
    if (row?.c === 0) {
      const stmtA = db.prepare(`INSERT INTO ayudantes (nombre, correoUAI, ramos, valor_hora, disponibilidad) VALUES (?,?,?,?,?)`);
      stmtA.run("Ana Torres", "ana.torres@uai.cl", "Calculo,Algebra", 12000, "Lun-Vie 9-18");
      stmtA.run("Luis Vega", "luis.vega@uai.cl", "Programacion,POO", 15000, "Lun-Sab 10-20");
      stmtA.finalize();
    }
  });

  db.get(`SELECT COUNT(*) as c FROM alumnos`, (err, row) => {
    if (row?.c === 0) {
      const stmt = db.prepare(`INSERT INTO alumnos (nombre, correoUAI) VALUES (?,?)`);
      stmt.run("Alumno Demo", "alumno.demo@uai.cl"); // id = 1
      stmt.finalize();
    }
  });
});

// ===== 2) ENDPOINTS =====

// --- Buscar ayudantes por ramo ---
app.get("/ayudantes", (req, res) => {
  const ramo = (req.query.ramo || "").toLowerCase();
  db.all(`SELECT * FROM ayudantes`, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    const out = ramo
      ? rows.filter(r => r.ramos.toLowerCase().split(",").map(s => s.trim()).includes(ramo))
      : rows;
    res.json(out);
  });
});

// --- Crear clase ---
app.post("/clases", (req, res) => {
  const { alumno_id, ayudante_id, ramo, fecha, hora } = req.body || {};
  if (!alumno_id || !ayudante_id || !ramo || !fecha || !hora) {
    return res.status(400).json({ error: "Faltan campos requeridos" });
  }
  const stmt = `INSERT INTO clases (alumno_id, ayudante_id, ramo, fecha, hora, estado)
                VALUES (?,?,?,?,?, 'pendiente')`;
  db.run(stmt, [alumno_id, ayudante_id, ramo, fecha, hora], function (err) {
    if (err) return res.status(500).json({ error: err.message });
    res.status(201).json({ id: this.lastID, estado: "pendiente" });
  });
});

// --- Confirmar clase ---
app.patch("/clases/:id/confirmar", (req, res) => {
  const id = req.params.id;
  db.run(`UPDATE clases SET estado='confirmada' WHERE id=?`, [id], function (err) {
    if (err) return res.status(500).json({ error: err.message });
    if (this.changes === 0) return res.status(404).json({ error: "Clase no encontrada" });
    res.json({ id, estado: "confirmada" });
  });
});

// --- Marcar clase como realizada ---
app.patch("/clases/:id/realizada", (req, res) => {
  const id = req.params.id;
  db.run(`UPDATE clases SET estado='realizada' WHERE id=?`, [id], function (err) {
    if (err) return res.status(500).json({ error: err.message });
    if (this.changes === 0) return res.status(404).json({ error: "Clase no encontrada" });
    res.json({ id, estado: "realizada" });
  });
});

// --- Eliminar clase ---
app.delete("/clases/:id", (req, res) => {
  const id = req.params.id;
  db.run(`DELETE FROM clases WHERE id=?`, [id], function (err) {
    if (err) return res.status(500).json({ error: err.message });
    if (this.changes === 0) return res.status(404).json({ error: "Clase no encontrada" });
    res.status(204).end();
  });
});

// --- Listar clases por alumno ---
app.get("/alumnos/:id/clases", (req, res) => {
  db.all(
    `SELECT c.*, a.nombre as ayudante_nombre
     FROM clases c JOIN ayudantes a ON a.id = c.ayudante_id
     WHERE c.alumno_id = ?
     ORDER BY c.id DESC`,
    [req.params.id],
    (err, rows) => {
      if (err) return res.status(500).json({ error: err.message });
      res.json(rows);
    }
  );
});

// --- Listar clases por ayudante (filtradas por estado) ---
app.get("/clases", (req, res) => {
  const { ayudante_id, estado } = req.query;
  let sql = `SELECT c.*, al.nombre as alumno_nombre
             FROM clases c JOIN alumnos al ON al.id = c.alumno_id WHERE 1=1`;
  const params = [];
  if (ayudante_id) {
    sql += ` AND c.ayudante_id = ?`;
    params.push(ayudante_id);
  }
  if (estado) {
    sql += ` AND c.estado = ?`;
    params.push(estado);
  }
  sql += " ORDER BY c.id DESC";
  db.all(sql, params, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

// ===== 3) SERVIDOR =====
const PORT = 3000;
app.listen(PORT, () => {
  console.log(`✅ Servidor en http://localhost:${PORT}`);
});
