require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');
const crypto = require('crypto');
const QRCode = require('qrcode');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const dbHost = process.env.DB_HOST || '127.0.0.1';
const useSsl = process.env.DB_SSL === 'true' || !['127.0.0.1', 'localhost'].includes(dbHost);

const pool = mysql.createPool({
  host: dbHost,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'hype_up',
  ...(useSsl ? { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } } : { allowPublicKeyRetrieval: true }),
  waitForConnections: true,
  connectionLimit: 10
});

// 1. AUTH (Rule 01)
app.post('/api/register', async (req, res) => {
  try {
    const { full_name, email, password, role } = req.body;
    if (!full_name || !email || !password) return res.status(400).json({ error: 'All fields required' });
    const safeRole = ['customer', 'organizer', 'staff'].includes(role) ? role : 'customer';
    const [result] = await pool.query(
      'INSERT INTO users (full_name, email, password, role) VALUES (?, ?, ?, ?)',
      [full_name, email, password, safeRole]
    );
    res.json({ user_id: result.insertId, full_name, email, role: safeRole });
  } catch (err) {
    res.status(400).json({ error: err.code === 'ER_DUP_ENTRY' ? 'Email already exists' : err.message });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const [rows] = await pool.query(
      'SELECT user_id, full_name, email, role FROM users WHERE email = ? AND password = ?',
      [email, password]
    );
    if (!rows.length) return res.status(401).json({ error: 'Invalid email or password' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. META (Venues & Artists)
app.get('/api/meta', async (req, res) => {
  try {
    const [venues] = await pool.query('SELECT * FROM venues ORDER BY venue_name');
    const [artists] = await pool.query('SELECT * FROM artists ORDER BY artist_name');
    res.json({ venues, artists });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. CONCERTS
app.get('/api/concerts', async (req, res) => {
  try {
    const includeAll = req.query.all === '1';
    const where = includeAll ? '' : "WHERE e.status = 'published' AND e.event_date >= CURDATE()";
    const [events] = await pool.query(`
      SELECT e.*, v.venue_name, v.address, v.capacity,
             GROUP_CONCAT(a.artist_name SEPARATOR ', ') AS artists
      FROM events e
      JOIN venues v ON e.venue_id = v.venue_id
      LEFT JOIN event_artists ea ON e.event_id = ea.event_id
      LEFT JOIN artists a ON ea.artist_id = a.artist_id
      ${where}
      GROUP BY e.event_id, e.organizer_id, e.venue_id, e.event_name, e.description, e.event_date, e.event_time, e.poster_url, e.status, v.venue_name, v.address, v.capacity
      ORDER BY e.event_date ASC
    `);
    const [tickets] = await pool.query('SELECT * FROM ticket_types');
    const byEvent = {};
    tickets.forEach(t => {
      byEvent[t.event_id] = byEvent[t.event_id] || [];
      byEvent[t.event_id].push(t);
    });
    res.json(events.map(e => ({ ...e, ticket_types: byEvent[e.event_id] || [] })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/concerts', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const { organizer_id, venue_id, event_name, description, event_date, event_time, artist_ids } = req.body;
    if (!organizer_id || !venue_id || !event_name || !event_date || !event_time || !artist_ids?.length) {
      return res.status(400).json({ error: 'Venue, event details, and at least one artist are required (Rules 02 & 03)' });
    }
    await conn.beginTransaction();
    const [ev] = await conn.query(
      'INSERT INTO events (organizer_id, venue_id, event_name, description, event_date, event_time, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [organizer_id, venue_id, event_name, description || '', event_date, event_time, 'draft']
    );
    for (const aid of artist_ids) {
      await conn.query('INSERT INTO event_artists (event_id, artist_id) VALUES (?, ?)', [ev.insertId, aid]);
    }
    await conn.commit();
    res.json({ event_id: ev.insertId, status: 'draft' });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

app.post('/api/ticket-types', async (req, res) => {
  try {
    const { event_id, category_name, price, total_quantity } = req.body;
    if (!event_id || !category_name || Number(price) <= 0 || Number(total_quantity) <= 0) {
      return res.status(400).json({ error: 'Price and quantity must be greater than zero (Rule 06)' });
    }
    const [r] = await pool.query(
      'INSERT INTO ticket_types (event_id, category_name, price, total_quantity, available_quantity) VALUES (?, ?, ?, ?, ?)',
      [event_id, category_name, price, total_quantity, total_quantity]
    );
    res.json({ ticket_type_id: r.insertId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/concerts/:id/publish', async (req, res) => {
  try {
    await pool.query("UPDATE events SET status = 'published' WHERE event_id = ?", [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. BOOKINGS & PAYMENTS (Rules 01, 07, 08, 09, 10, 11)
app.post('/api/bookings', async (req, res) => {
  try {
    const { user_id, ticket_type_id, quantity } = req.body;
    if (!user_id) return res.status(401).json({ error: 'Please log in before booking (Rule 01)' });
    const qty = Number(quantity);
    if (!ticket_type_id || qty <= 0) return res.status(400).json({ error: 'Invalid ticket or quantity' });

    const [rows] = await pool.query(`
      SELECT tt.*, e.status, e.event_date
      FROM ticket_types tt
      JOIN events e ON tt.event_id = e.event_id
      WHERE tt.ticket_type_id = ?
    `, [ticket_type_id]);

    if (!rows.length) return res.status(404).json({ error: 'Ticket category not found' });
    const tt = rows[0];
    if (tt.status !== 'published' || new Date(tt.event_date) < new Date(new Date().toDateString())) {
      return res.status(400).json({ error: 'Can only book published and upcoming concerts (Rule 07)' });
    }
    if (qty > tt.available_quantity) {
      return res.status(400).json({ error: `Only ${tt.available_quantity} tickets available (Rule 08)` });
    }

    const total_amount = (Number(tt.price) * qty).toFixed(2);
    const [b] = await pool.query(
      'INSERT INTO bookings (user_id, ticket_type_id, quantity, total_amount, booking_status) VALUES (?, ?, ?, ?, ?)',
      [user_id, ticket_type_id, qty, total_amount, 'pending']
    );
    res.json({ booking_id: b.insertId, total_amount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/payments', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const { booking_id, payment_method, simulate_fail } = req.body;
    await conn.beginTransaction();

    const [bRows] = await conn.query('SELECT * FROM bookings WHERE booking_id = ? FOR UPDATE', [booking_id]);
    if (!bRows.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Booking not found' });
    }
    const booking = bRows[0];
    if (booking.booking_status === 'confirmed') {
      await conn.rollback();
      return res.status(400).json({ error: 'Booking already paid' });
    }

    if (simulate_fail) {
      await conn.query(
        'INSERT INTO payments (booking_id, amount, payment_method, payment_status) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE payment_status = ?',
        [booking_id, booking.total_amount, payment_method || 'card', 'failed', 'failed']
      );
      await conn.commit();
      return res.status(402).json({ error: 'Payment failed. Digital tickets not generated (Rule 10).' });
    }

    const [ttRows] = await conn.query('SELECT available_quantity FROM ticket_types WHERE ticket_type_id = ? FOR UPDATE', [booking.ticket_type_id]);
    if (ttRows[0].available_quantity < booking.quantity) {
      await conn.rollback();
      return res.status(400).json({ error: 'Not enough tickets remaining (Rule 08)' });
    }

    await conn.query('UPDATE ticket_types SET available_quantity = available_quantity - ? WHERE ticket_type_id = ?', [booking.quantity, booking.ticket_type_id]);
    await conn.query("UPDATE bookings SET booking_status = 'confirmed' WHERE booking_id = ?", [booking_id]);
    await conn.query(
      'INSERT INTO payments (booking_id, amount, payment_method, payment_status, paid_at) VALUES (?, ?, ?, ?, NOW()) ON DUPLICATE KEY UPDATE payment_status = ?, paid_at = NOW()',
      [booking_id, booking.total_amount, payment_method || 'card', 'completed', 'completed']
    );

    const generated = [];
    for (let i = 0; i < booking.quantity; i++) {
      const code = 'HYP-' + crypto.randomBytes(4).toString('hex').toUpperCase();
      const qrDataUrl = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(code)}`;
      await conn.query(
        'INSERT INTO tickets (booking_id, ticket_code, ticket_status, ticket_url) VALUES (?, ?, ?, ?)',
        [booking_id, code, 'valid', qrDataUrl]
      );
      generated.push({ ticket_code: code, ticket_url: qrDataUrl });
    }

    await conn.commit();
    res.json({ status: 'confirmed', tickets: generated });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

// 5. MY TICKETS
app.get('/api/my-tickets/:userId', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT t.*, b.booking_date, tt.category_name, e.event_name, e.event_date, e.event_time, v.venue_name
      FROM tickets t
      JOIN bookings b ON t.booking_id = b.booking_id
      JOIN ticket_types tt ON b.ticket_type_id = tt.ticket_type_id
      JOIN events e ON tt.event_id = e.event_id
      JOIN venues v ON e.venue_id = v.venue_id
      WHERE b.user_id = ?
      ORDER BY t.ticket_id DESC
    `, [req.params.userId]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. STAFF ENTRY VALIDATION (Rule 12)
app.post('/api/tickets/checkin', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const { ticket_code } = req.body;
    await conn.beginTransaction();
    const [rows] = await conn.query(`
      SELECT t.*, e.event_name, tt.category_name, u.full_name
      FROM tickets t
      JOIN bookings b ON t.booking_id = b.booking_id
      JOIN users u ON b.user_id = u.user_id
      JOIN ticket_types tt ON b.ticket_type_id = tt.ticket_type_id
      JOIN events e ON tt.event_id = e.event_id
      WHERE t.ticket_code = ? FOR UPDATE
    `, [ticket_code?.trim()]);

    if (!rows.length) {
      await conn.rollback();
      return res.status(404).json({ valid: false, message: 'REJECT ENTRY: Ticket code not found.' });
    }
    const ticket = rows[0];
    if (ticket.ticket_status === 'used') {
      await conn.rollback();
      return res.status(400).json({
        valid: false,
        message: `REJECT ENTRY: Ticket already used at ${new Date(ticket.checked_in_at).toLocaleString()} (Rule 12).`,
        ticket
      });
    }

    await conn.query("UPDATE tickets SET ticket_status = 'used', checked_in_at = NOW() WHERE ticket_id = ?", [ticket.ticket_id]);
    await conn.commit();
    res.json({ valid: true, message: 'ALLOW ENTRY: Ticket marked as Used.', ticket });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

// 7. ORGANIZER SALES MONITOR & DASHBOARD STATS
app.get('/api/dashboard/stats', async (req, res) => {
  try {
    const [[{ total_revenue }]] = await pool.query("SELECT COALESCE(SUM(total_amount), 0) AS total_revenue FROM bookings WHERE booking_status = 'confirmed'");
    const [[{ total_bookings }]] = await pool.query('SELECT COUNT(*) AS total_bookings FROM bookings');
    const [[{ published_concerts }]] = await pool.query("SELECT COUNT(*) AS published_concerts FROM events WHERE status = 'published'");
    const [[{ tickets_checked_in }]] = await pool.query("SELECT COUNT(*) AS tickets_checked_in FROM tickets WHERE ticket_status = 'used'");
    const [[{ total_tickets }]] = await pool.query('SELECT COUNT(*) AS total_tickets FROM tickets');
    const [revenue_by_concert] = await pool.query(`
      SELECT e.event_name,
             COALESCE(SUM(CASE WHEN b.booking_status = 'confirmed' THEN b.total_amount ELSE 0 END), 0) AS revenue,
             COALESCE(SUM(CASE WHEN b.booking_status = 'confirmed' THEN b.quantity ELSE 0 END), 0) AS tickets_sold
      FROM events e
      LEFT JOIN ticket_types tt ON e.event_id = tt.event_id
      LEFT JOIN bookings b ON tt.ticket_type_id = b.ticket_type_id
      GROUP BY e.event_id, e.event_name
      ORDER BY revenue DESC
    `);
    const [inventory_summary] = await pool.query(`
      SELECT COALESCE(SUM(total_quantity - available_quantity), 0) AS sold,
             COALESCE(SUM(available_quantity), 0) AS available
      FROM ticket_types
    `);
    res.json({
      total_revenue,
      total_bookings,
      published_concerts,
      tickets_checked_in,
      total_tickets,
      revenue_by_concert,
      inventory_summary: inventory_summary[0] || { sold: 0, available: 0 }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// FULL CRUD: Concerts (Update & Delete)
app.put('/api/concerts/:id', async (req, res) => {
  try {
    const { event_name, description, event_date, event_time, venue_id, status } = req.body;
    await pool.query(
      'UPDATE events SET event_name=?, description=?, event_date=?, event_time=?, venue_id=?, status=? WHERE event_id=?',
      [event_name, description, event_date, event_time, venue_id, status, req.params.id]
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/concerts/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM events WHERE event_id = ?', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: 'Cannot delete concert with existing bookings.' });
  }
});

// FULL CRUD: Venues & Artists (Create, Update, Delete)
app.post('/api/venues', async (req, res) => {
  try {
    const { venue_name, address, capacity } = req.body;
    const [r] = await pool.query('INSERT INTO venues (venue_name, address, capacity) VALUES (?, ?, ?)', [venue_name, address, capacity]);
    res.json({ venue_id: r.insertId });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

app.delete('/api/venues/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM venues WHERE venue_id = ?', [req.params.id]);
    res.json({ ok: true });
  } catch (err) { res.status(400).json({ error: 'Venue is in use by a concert.' }); }
});

app.post('/api/artists', async (req, res) => {
  try {
    const { artist_name, genre, biography } = req.body;
    const [r] = await pool.query('INSERT INTO artists (artist_name, genre, biography) VALUES (?, ?, ?)', [artist_name, genre, biography || '']);
    res.json({ artist_id: r.insertId });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

app.delete('/api/artists/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM artists WHERE artist_id = ?', [req.params.id]);
    res.json({ ok: true });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// FULL CRUD: Ticket Categories (Update & Delete)
app.put('/api/ticket-types/:id', async (req, res) => {
  try {
    const { category_name, price, available_quantity } = req.body;
    if (Number(price) <= 0) return res.status(400).json({ error: 'Price must be > 0 (Rule 06)' });
    await pool.query('UPDATE ticket_types SET category_name=?, price=?, available_quantity=? WHERE ticket_type_id=?', [category_name, price, available_quantity, req.params.id]);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/ticket-types/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM ticket_types WHERE ticket_type_id = ?', [req.params.id]);
    res.json({ ok: true });
  } catch (err) { res.status(400).json({ error: 'Cannot delete category with existing bookings.' }); }
});

// FULL CRUD: Bookings (Cancel/Delete)
app.delete('/api/bookings/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM bookings WHERE booking_id = ?', [req.params.id]);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/organizer/sales', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT b.booking_id, u.full_name AS customer, e.event_name, tt.category_name,
             b.quantity, b.total_amount, b.booking_status, b.booking_date
      FROM bookings b
      JOIN users u ON b.user_id = u.user_id
      JOIN ticket_types tt ON b.ticket_type_id = tt.ticket_type_id
      JOIN events e ON tt.event_id = e.event_id
      ORDER BY b.booking_id DESC
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`HYPE UP server running at http://localhost:${PORT}`));
