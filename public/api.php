<?php
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }

// ==========================================
// AWARDSPACE DATABASE CONFIG (Update these 4 values from Database Manager)
// ==========================================
$servername   = "fdb1034.awardspace.net";
$username     = "4440638_database";
$password     = "YOUR_DB_PASSWORD";
$databasename = "4440638_database";
$port         = 3306;

$conn = new mysqli($servername, $username, $password, $databasename, $port);
if ($conn->connect_error) {
  http_response_code(500);
  echo json_encode(['error' => 'DB Connection failed: ' . $conn->connect_error]);
  exit;
}
$conn->set_charset('utf8mb4');

$method = $_SERVER['REQUEST_METHOD'];
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$path = preg_replace('#^.*/api#', '', $path);
$body = json_decode(file_get_contents('php://input'), true) ?? [];

function respond($data, $code = 200) {
  http_response_code($code);
  echo json_encode($data);
  exit;
}

// 1. AUTH
if ($method === 'POST' && $path === '/register') {
  $full_name = $body['full_name'] ?? '';
  $email = $body['email'] ?? '';
  $pw = $body['password'] ?? '';
  $role = in_array($body['role'] ?? '', ['customer', 'organizer', 'staff']) ? $body['role'] : 'customer';
  if (!$full_name || !$email || !$pw) respond(['error' => 'All fields required'], 400);
  $stmt = $conn->prepare('INSERT INTO users (full_name, email, password, role) VALUES (?, ?, ?, ?)');
  $stmt->bind_param('ssss', $full_name, $email, $pw, $role);
  if (!$stmt->execute()) respond(['error' => 'Email already exists'], 400);
  respond(['user_id' => $stmt->insert_id, 'full_name' => $full_name, 'email' => $email, 'role' => $role]);
}

if ($method === 'POST' && $path === '/login') {
  $email = $body['email'] ?? '';
  $pw = $body['password'] ?? '';
  $stmt = $conn->prepare('SELECT user_id, full_name, email, role FROM users WHERE email = ? AND password = ?');
  $stmt->bind_param('ss', $email, $pw);
  $stmt->execute();
  $res = $stmt->get_result()->fetch_assoc();
  if (!$res) respond(['error' => 'Invalid email or password'], 401);
  respond($res);
}

// 2. META (Venues & Artists)
if ($method === 'GET' && $path === '/meta') {
  $venues = $conn->query('SELECT * FROM venues ORDER BY venue_name')->fetch_all(MYSQLI_ASSOC);
  $artists = $conn->query('SELECT * FROM artists ORDER BY artist_name')->fetch_all(MYSQLI_ASSOC);
  respond(['venues' => $venues, 'artists' => $artists]);
}

if ($method === 'POST' && $path === '/venues') {
  $stmt = $conn->prepare('INSERT INTO venues (venue_name, address, capacity) VALUES (?, ?, ?)');
  $stmt->bind_param('ssi', $body['venue_name'], $body['address'], $body['capacity']);
  if (!$stmt->execute()) respond(['error' => $conn->error], 400);
  respond(['venue_id' => $stmt->insert_id]);
}

if ($method === 'DELETE' && preg_match('#^/venues/(\d+)$#', $path, $m)) {
  $id = (int)$m[1];
  if (!$conn->query("DELETE FROM venues WHERE venue_id = $id")) respond(['error' => 'Venue is in use by a concert.'], 400);
  respond(['ok' => true]);
}

if ($method === 'POST' && $path === '/artists') {
  $bio = $body['biography'] ?? '';
  $stmt = $conn->prepare('INSERT INTO artists (artist_name, genre, biography) VALUES (?, ?, ?)');
  $stmt->bind_param('sss', $body['artist_name'], $body['genre'], $bio);
  if (!$stmt->execute()) respond(['error' => $conn->error], 400);
  respond(['artist_id' => $stmt->insert_id]);
}

if ($method === 'DELETE' && preg_match('#^/artists/(\d+)$#', $path, $m)) {
  $id = (int)$m[1];
  $conn->query("DELETE FROM artists WHERE artist_id = $id");
  respond(['ok' => true]);
}

// 3. CONCERTS
if ($method === 'GET' && $path === '/concerts') {
  $all = ($_GET['all'] ?? '') === '1';
  $where = $all ? '' : "WHERE e.status = 'published' AND e.event_date >= CURDATE()";
  $events = $conn->query("
    SELECT e.*, v.venue_name, v.address, v.capacity,
           GROUP_CONCAT(a.artist_name SEPARATOR ', ') AS artists
    FROM events e
    JOIN venues v ON e.venue_id = v.venue_id
    LEFT JOIN event_artists ea ON e.event_id = ea.event_id
    LEFT JOIN artists a ON ea.artist_id = a.artist_id
    $where
    GROUP BY e.event_id
    ORDER BY e.event_date ASC
  ")->fetch_all(MYSQLI_ASSOC);

  $tickets = $conn->query('SELECT * FROM ticket_types')->fetch_all(MYSQLI_ASSOC);
  $byEvent = [];
  foreach ($tickets as $t) $byEvent[$t['event_id']][] = $t;
  foreach ($events as &$e) $e['ticket_types'] = $byEvent[$e['event_id']] ?? [];
  respond($events);
}

if ($method === 'POST' && $path === '/concerts') {
  $artists = $body['artist_ids'] ?? [];
  if (empty($body['organizer_id']) || empty($body['venue_id']) || empty($body['event_name']) || empty($artists)) {
    respond(['error' => 'Venue, event details, and at least one artist are required (Rules 02 & 03)'], 400);
  }
  $conn->begin_transaction();
  $desc = $body['description'] ?? '';
  $status = 'draft';
  $stmt = $conn->prepare('INSERT INTO events (organizer_id, venue_id, event_name, description, event_date, event_time, status) VALUES (?, ?, ?, ?, ?, ?, ?)');
  $stmt->bind_param('iisssss', $body['organizer_id'], $body['venue_id'], $body['event_name'], $desc, $body['event_date'], $body['event_time'], $status);
  $stmt->execute();
  $evId = $stmt->insert_id;
  foreach ($artists as $aid) {
    $aid = (int)$aid;
    $conn->query("INSERT INTO event_artists (event_id, artist_id) VALUES ($evId, $aid)");
  }
  $conn->commit();
  respond(['event_id' => $evId, 'status' => 'draft']);
}

if ($method === 'PUT' && preg_match('#^/concerts/(\d+)$#', $path, $m)) {
  $id = (int)$m[1];
  $stmt = $conn->prepare('UPDATE events SET event_name=?, description=?, event_date=?, event_time=?, venue_id=?, status=? WHERE event_id=?');
  $stmt->bind_param('ssssisi', $body['event_name'], $body['description'], $body['event_date'], $body['event_time'], $body['venue_id'], $body['status'], $id);
  $stmt->execute();
  respond(['ok' => true]);
}

if ($method === 'DELETE' && preg_match('#^/concerts/(\d+)$#', $path, $m)) {
  $id = (int)$m[1];
  if (!$conn->query("DELETE FROM events WHERE event_id = $id")) respond(['error' => 'Cannot delete concert with existing bookings.'], 400);
  respond(['ok' => true]);
}

// 4. TICKET TYPES
if ($method === 'POST' && $path === '/ticket-types') {
  if (($body['price'] ?? 0) <= 0 || ($body['total_quantity'] ?? 0) <= 0) {
    respond(['error' => 'Price and quantity must be greater than zero (Rule 06)'], 400);
  }
  $stmt = $conn->prepare('INSERT INTO ticket_types (event_id, category_name, price, total_quantity, available_quantity) VALUES (?, ?, ?, ?, ?)');
  $stmt->bind_param('isdii', $body['event_id'], $body['category_name'], $body['price'], $body['total_quantity'], $body['total_quantity']);
  $stmt->execute();
  respond(['ticket_type_id' => $stmt->insert_id]);
}

// 5. BOOKINGS & PAYMENTS
if ($method === 'POST' && $path === '/bookings') {
  $uid = (int)($body['user_id'] ?? 0);
  $ttid = (int)($body['ticket_type_id'] ?? 0);
  $qty = (int)($body['quantity'] ?? 0);
  if (!$uid) respond(['error' => 'Please log in before booking (Rule 01)'], 401);
  if (!$ttid || $qty <= 0) respond(['error' => 'Invalid ticket or quantity'], 400);

  $tt = $conn->query("SELECT tt.*, e.status, e.event_date FROM ticket_types tt JOIN events e ON tt.event_id = e.event_id WHERE tt.ticket_type_id = $ttid")->fetch_assoc();
  if (!$tt) respond(['error' => 'Ticket category not found'], 404);
  if ($tt['status'] !== 'published' || $tt['event_date'] < date('Y-m-d')) {
    respond(['error' => 'Can only book published and upcoming concerts (Rule 07)'], 400);
  }
  if ($qty > $tt['available_quantity']) {
    respond(['error' => "Only {$tt['available_quantity']} tickets available (Rule 08)"], 400);
  }
  $total = number_format($tt['price'] * $qty, 2, '.', '');
  $stmt = $conn->prepare("INSERT INTO bookings (user_id, ticket_type_id, quantity, total_amount, booking_status) VALUES (?, ?, ?, ?, 'pending')");
  $stmt->bind_param('iiid', $uid, $ttid, $qty, $total);
  $stmt->execute();
  respond(['booking_id' => $stmt->insert_id, 'total_amount' => $total]);
}

if ($method === 'DELETE' && preg_match('#^/bookings/(\d+)$#', $path, $m)) {
  $id = (int)$m[1];
  $conn->query("DELETE FROM bookings WHERE booking_id = $id");
  respond(['ok' => true]);
}

if ($method === 'POST' && $path === '/payments') {
  $bid = (int)($body['booking_id'] ?? 0);
  $conn->begin_transaction();
  $booking = $conn->query("SELECT * FROM bookings WHERE booking_id = $bid FOR UPDATE")->fetch_assoc();
  if (!$booking) { $conn->rollback(); respond(['error' => 'Booking not found'], 404); }
  if ($booking['booking_status'] === 'confirmed') { $conn->rollback(); respond(['error' => 'Booking already paid'], 400); }

  $tt = $conn->query("SELECT available_quantity FROM ticket_types WHERE ticket_type_id = {$booking['ticket_type_id']} FOR UPDATE")->fetch_assoc();
  if ($tt['available_quantity'] < $booking['quantity']) { $conn->rollback(); respond(['error' => 'Not enough tickets remaining (Rule 08)'], 400); }

  $conn->query("UPDATE ticket_types SET available_quantity = available_quantity - {$booking['quantity']} WHERE ticket_type_id = {$booking['ticket_type_id']}");
  $conn->query("UPDATE bookings SET booking_status = 'confirmed' WHERE booking_id = $bid");
  $pm = $conn->real_escape_string($body['payment_method'] ?? 'card');
  $conn->query("INSERT INTO payments (booking_id, amount, payment_method, payment_status, paid_at) VALUES ($bid, {$booking['total_amount']}, '$pm', 'completed', NOW()) ON DUPLICATE KEY UPDATE payment_status='completed', paid_at=NOW()");

  $generated = [];
  for ($i = 0; $i < $booking['quantity']; $i++) {
    $code = 'HYP-' . strtoupper(bin2hex(random_bytes(4)));
    $qrUrl = 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=' . urlencode($code);
    $stmt = $conn->prepare("INSERT INTO tickets (booking_id, ticket_code, ticket_status, ticket_url) VALUES (?, ?, 'valid', ?)");
    $stmt->bind_param('iss', $bid, $code, $qrUrl);
    $stmt->execute();
    $generated[] = ['ticket_code' => $code, 'ticket_url' => $qrUrl];
  }
  $conn->commit();
  respond(['status' => 'confirmed', 'tickets' => $generated]);
}

// 6. MY TICKETS & STAFF CHECK-IN
if ($method === 'GET' && preg_match('#^/my-tickets/(\d+)$#', $path, $m)) {
  $uid = (int)$m[1];
  $rows = $conn->query("
    SELECT t.*, b.booking_date, tt.category_name, e.event_name, e.event_date, e.event_time, v.venue_name
    FROM tickets t
    JOIN bookings b ON t.booking_id = b.booking_id
    JOIN ticket_types tt ON b.ticket_type_id = tt.ticket_type_id
    JOIN events e ON tt.event_id = e.event_id
    JOIN venues v ON e.venue_id = v.venue_id
    WHERE b.user_id = $uid
    ORDER BY t.ticket_id DESC
  ")->fetch_all(MYSQLI_ASSOC);
  respond($rows);
}

if ($method === 'POST' && $path === '/tickets/checkin') {
  $code = trim($body['ticket_code'] ?? '');
  $conn->begin_transaction();
  $stmt = $conn->prepare("
    SELECT t.*, e.event_name, tt.category_name, u.full_name
    FROM tickets t
    JOIN bookings b ON t.booking_id = b.booking_id
    JOIN users u ON b.user_id = u.user_id
    JOIN ticket_types tt ON b.ticket_type_id = tt.ticket_type_id
    JOIN events e ON tt.event_id = e.event_id
    WHERE t.ticket_code = ? FOR UPDATE
  ");
  $stmt->bind_param('s', $code);
  $stmt->execute();
  $ticket = $stmt->get_result()->fetch_assoc();

  if (!$ticket) { $conn->rollback(); respond(['valid' => false, 'message' => 'REJECT ENTRY: Ticket code not found.'], 404); }
  if ($ticket['ticket_status'] === 'used') {
    $conn->rollback();
    respond(['valid' => false, 'message' => "REJECT ENTRY: Ticket already used at {$ticket['checked_in_at']} (Rule 12).", 'ticket' => $ticket], 400);
  }
  $conn->query("UPDATE tickets SET ticket_status = 'used', checked_in_at = NOW() WHERE ticket_id = {$ticket['ticket_id']}");
  $conn->commit();
  respond(['valid' => true, 'message' => 'ALLOW ENTRY: Ticket marked as Used.', 'ticket' => $ticket]);
}

// 7. DASHBOARD STATS & SALES
if ($method === 'GET' && $path === '/dashboard/stats') {
  $total_revenue = $conn->query("SELECT COALESCE(SUM(total_amount), 0) AS v FROM bookings WHERE booking_status = 'confirmed'")->fetch_assoc()['v'];
  $total_bookings = $conn->query('SELECT COUNT(*) AS v FROM bookings')->fetch_assoc()['v'];
  $published_concerts = $conn->query("SELECT COUNT(*) AS v FROM events WHERE status = 'published'")->fetch_assoc()['v'];
  $tickets_checked_in = $conn->query("SELECT COUNT(*) AS v FROM tickets WHERE ticket_status = 'used'")->fetch_assoc()['v'];
  $total_tickets = $conn->query('SELECT COUNT(*) AS v FROM tickets')->fetch_assoc()['v'];
  $revenue_by_concert = $conn->query("
    SELECT e.event_name,
           COALESCE(SUM(CASE WHEN b.booking_status = 'confirmed' THEN b.total_amount ELSE 0 END), 0) AS revenue,
           COALESCE(SUM(CASE WHEN b.booking_status = 'confirmed' THEN b.quantity ELSE 0 END), 0) AS tickets_sold
    FROM events e
    LEFT JOIN ticket_types tt ON e.event_id = tt.event_id
    LEFT JOIN bookings b ON tt.ticket_type_id = b.ticket_type_id
    GROUP BY e.event_id, e.event_name
    ORDER BY revenue DESC
  ")->fetch_all(MYSQLI_ASSOC);
  $inv = $conn->query('SELECT COALESCE(SUM(total_quantity - available_quantity), 0) AS sold, COALESCE(SUM(available_quantity), 0) AS available FROM ticket_types')->fetch_assoc();
  respond([
    'total_revenue' => $total_revenue,
    'total_bookings' => $total_bookings,
    'published_concerts' => $published_concerts,
    'tickets_checked_in' => $tickets_checked_in,
    'total_tickets' => $total_tickets,
    'revenue_by_concert' => $revenue_by_concert,
    'inventory_summary' => $inv
  ]);
}

if ($method === 'GET' && $path === '/organizer/sales') {
  $rows = $conn->query("
    SELECT b.booking_id, u.full_name AS customer, e.event_name, tt.category_name,
           b.quantity, b.total_amount, b.booking_status, b.booking_date
    FROM bookings b
    JOIN users u ON b.user_id = u.user_id
    JOIN ticket_types tt ON b.ticket_type_id = tt.ticket_type_id
    JOIN events e ON tt.event_id = e.event_id
    ORDER BY b.booking_id DESC
  ")->fetch_all(MYSQLI_ASSOC);
  respond($rows);
}

respond(['error' => 'Endpoint not found'], 404);
