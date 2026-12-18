-- HYPE UP: Full Demo Database with Dummy Concerts, Bookings, Payments & Tickets
-- Import this file into phpMyAdmin (Import tab or SQL tab)

DROP DATABASE IF EXISTS hype_up;
CREATE DATABASE hype_up CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE hype_up;

-- 1. USERS
CREATE TABLE users (
  user_id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  role ENUM('customer', 'organizer', 'staff') NOT NULL DEFAULT 'customer',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. VENUES
CREATE TABLE venues (
  venue_id INT AUTO_INCREMENT PRIMARY KEY,
  venue_name VARCHAR(150) NOT NULL,
  address VARCHAR(255) NOT NULL,
  capacity INT NOT NULL CHECK (capacity > 0)
);

-- 3. ARTISTS
CREATE TABLE artists (
  artist_id INT AUTO_INCREMENT PRIMARY KEY,
  artist_name VARCHAR(150) NOT NULL,
  genre VARCHAR(80) NOT NULL,
  biography TEXT,
  image_url VARCHAR(255)
);

-- 4. EVENTS (Concerts)
CREATE TABLE events (
  event_id INT AUTO_INCREMENT PRIMARY KEY,
  organizer_id INT NOT NULL,
  venue_id INT NOT NULL,
  event_name VARCHAR(180) NOT NULL,
  description TEXT,
  event_date DATE NOT NULL,
  event_time TIME NOT NULL,
  poster_url VARCHAR(255),
  status ENUM('draft', 'published') NOT NULL DEFAULT 'draft',
  FOREIGN KEY (organizer_id) REFERENCES users(user_id) ON DELETE CASCADE,
  FOREIGN KEY (venue_id) REFERENCES venues(venue_id) ON DELETE RESTRICT
);

-- 5. EVENT_ARTISTS (M:N)
CREATE TABLE event_artists (
  event_id INT NOT NULL,
  artist_id INT NOT NULL,
  PRIMARY KEY (event_id, artist_id),
  FOREIGN KEY (event_id) REFERENCES events(event_id) ON DELETE CASCADE,
  FOREIGN KEY (artist_id) REFERENCES artists(artist_id) ON DELETE CASCADE
);

-- 6. TICKET_TYPES
CREATE TABLE ticket_types (
  ticket_type_id INT AUTO_INCREMENT PRIMARY KEY,
  event_id INT NOT NULL,
  category_name VARCHAR(80) NOT NULL,
  price DECIMAL(10,2) NOT NULL CHECK (price > 0),
  total_quantity INT NOT NULL CHECK (total_quantity > 0),
  available_quantity INT NOT NULL CHECK (available_quantity >= 0),
  FOREIGN KEY (event_id) REFERENCES events(event_id) ON DELETE CASCADE
);

-- 7. BOOKINGS
CREATE TABLE bookings (
  booking_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  ticket_type_id INT NOT NULL,
  quantity INT NOT NULL CHECK (quantity > 0),
  total_amount DECIMAL(10,2) NOT NULL,
  booking_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  booking_status ENUM('pending', 'confirmed', 'cancelled') NOT NULL DEFAULT 'pending',
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  FOREIGN KEY (ticket_type_id) REFERENCES ticket_types(ticket_type_id) ON DELETE RESTRICT
);

-- 8. PAYMENTS
CREATE TABLE payments (
  payment_id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL UNIQUE,
  amount DECIMAL(10,2) NOT NULL,
  payment_method VARCHAR(50) NOT NULL DEFAULT 'card',
  payment_status ENUM('pending', 'completed', 'failed') NOT NULL DEFAULT 'pending',
  paid_at DATETIME NULL,
  FOREIGN KEY (booking_id) REFERENCES bookings(booking_id) ON DELETE CASCADE
);

-- 9. TICKETS
CREATE TABLE tickets (
  ticket_id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL,
  ticket_code VARCHAR(64) NOT NULL UNIQUE,
  ticket_status ENUM('valid', 'used') NOT NULL DEFAULT 'valid',
  checked_in_at DATETIME NULL,
  ticket_url VARCHAR(255) NOT NULL,
  FOREIGN KEY (booking_id) REFERENCES bookings(booking_id) ON DELETE CASCADE
);

-- ==========================================
-- DUMMY SEED DATA
-- ==========================================
INSERT INTO users (full_name, email, password, role) VALUES
('Alex Organizer', 'organizer@hypeup.com', 'demo123', 'organizer'),
('Jamie Customer', 'customer@hypeup.com', 'demo123', 'customer'),
('Sam Staff', 'staff@hypeup.com', 'demo123', 'staff'),
('Maya Lin', 'maya@hypeup.com', 'demo123', 'customer');

INSERT INTO venues (venue_name, address, capacity) VALUES
('Neon Arena', '100 Downtown Blvd, Metro City', 5000),
('Skyline Amphitheater', '42 Harbor Way, Metro City', 2500),
('Obsidian Club', '88 Underground Ave, Metro City', 800);

INSERT INTO artists (artist_name, genre, biography, image_url) VALUES
('The Midnight Pulse', 'Synthwave', 'Electronic synthwave trio known for high-energy live visuals.', ''),
('Luna & The Echoes', 'Indie Pop', 'Dreamy indie pop band touring their latest album.', ''),
('DJ Nova', 'EDM', 'Festival headliner bringing bass and laser shows.', ''),
('Kuro', 'Techno', 'Minimal dark techno producer and live hardware performer.', '');

INSERT INTO events (organizer_id, venue_id, event_name, description, event_date, event_time, poster_url, status) VALUES
(1, 1, 'NEON NIGHTS TOUR 2027', 'An electrifying night of synthwave and EDM under the lasers.', '2027-06-15', '20:00:00', '', 'published'),
(1, 2, 'SUNSET ECHOES LIVE', 'Open-air indie pop experience by the harbor.', '2027-07-22', '18:30:00', '', 'published'),
(1, 3, 'OBSIDIAN AFTERHOURS', 'Late-night minimal techno showcase.', '2027-09-10', '23:00:00', '', 'published'),
(1, 1, 'WINTER BASS FESTIVAL', 'Upcoming winter electronic music showcase (Draft).', '2027-12-05', '19:00:00', '', 'draft');

INSERT INTO event_artists (event_id, artist_id) VALUES
(1, 1), (1, 3),
(2, 2),
(3, 4),
(4, 3), (4, 4);

INSERT INTO ticket_types (event_id, category_name, price, total_quantity, available_quantity) VALUES
(1, 'General Admission', 49.00, 300, 297),
(1, 'VIP Front Row', 129.00, 50, 48),
(2, 'Lawn Pass', 35.00, 200, 198),
(2, 'Backstage Lounge', 150.00, 25, 24),
(3, 'Early Entry', 29.00, 150, 149),
(4, 'Standard Pass', 59.00, 400, 400);

-- Dummy Bookings (Confirmed)
INSERT INTO bookings (user_id, ticket_type_id, quantity, total_amount, booking_status) VALUES
(2, 1, 3, 147.00, 'confirmed'),
(2, 2, 2, 258.00, 'confirmed'),
(4, 3, 2, 70.00, 'confirmed'),
(4, 4, 1, 150.00, 'confirmed'),
(2, 5, 1, 29.00, 'confirmed');

-- Dummy Payments
INSERT INTO payments (booking_id, amount, payment_method, payment_status, paid_at) VALUES
(1, 147.00, 'card', 'completed', NOW()),
(2, 258.00, 'card', 'completed', NOW()),
(3, 70.00, 'card', 'completed', NOW()),
(4, 150.00, 'card', 'completed', NOW()),
(5, 29.00, 'card', 'completed', NOW());

-- Dummy Digital Tickets (mix of 'valid' and 'used' for Check-In & Dashboard stats)
INSERT INTO tickets (booking_id, ticket_code, ticket_status, checked_in_at, ticket_url) VALUES
(1, 'HYP-DEMO1001', 'used', NOW(), 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=HYP-DEMO1001'),
(1, 'HYP-DEMO1002', 'valid', NULL, 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=HYP-DEMO1002'),
(1, 'HYP-DEMO1003', 'valid', NULL, 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=HYP-DEMO1003'),
(2, 'HYP-DEMO2001', 'used', NOW(), 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=HYP-DEMO2001'),
(2, 'HYP-DEMO2002', 'valid', NULL, 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=HYP-DEMO2002'),
(3, 'HYP-DEMO3001', 'valid', NULL, 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=HYP-DEMO3001'),
(3, 'HYP-DEMO3002', 'valid', NULL, 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=HYP-DEMO3002'),
(4, 'HYP-DEMO4001', 'used', NOW(), 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=HYP-DEMO4001'),
(5, 'HYP-DEMO5001', 'valid', NULL, 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=HYP-DEMO5001');
