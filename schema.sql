-- HYPE UP: Concert Ticket Booking System
-- Import this file into phpMyAdmin (SQL tab or Import tab)

CREATE DATABASE IF NOT EXISTS hype_up CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE hype_up;

-- 1. USERS
CREATE TABLE IF NOT EXISTS users (
  user_id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  role ENUM('customer', 'organizer', 'staff') NOT NULL DEFAULT 'customer',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. VENUES
CREATE TABLE IF NOT EXISTS venues (
  venue_id INT AUTO_INCREMENT PRIMARY KEY,
  venue_name VARCHAR(150) NOT NULL,
  address VARCHAR(255) NOT NULL,
  capacity INT NOT NULL CHECK (capacity > 0)
);

-- 3. ARTISTS
CREATE TABLE IF NOT EXISTS artists (
  artist_id INT AUTO_INCREMENT PRIMARY KEY,
  artist_name VARCHAR(150) NOT NULL,
  genre VARCHAR(80) NOT NULL,
  biography TEXT,
  image_url VARCHAR(255)
);

-- 4. EVENTS (Concerts)
CREATE TABLE IF NOT EXISTS events (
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

-- 5. EVENT_ARTISTS (M:N PERFORM relationship)
CREATE TABLE IF NOT EXISTS event_artists (
  event_id INT NOT NULL,
  artist_id INT NOT NULL,
  PRIMARY KEY (event_id, artist_id),
  FOREIGN KEY (event_id) REFERENCES events(event_id) ON DELETE CASCADE,
  FOREIGN KEY (artist_id) REFERENCES artists(artist_id) ON DELETE CASCADE
);

-- 6. TICKET_TYPES (Categories per concert)
CREATE TABLE IF NOT EXISTS ticket_types (
  ticket_type_id INT AUTO_INCREMENT PRIMARY KEY,
  event_id INT NOT NULL,
  category_name VARCHAR(80) NOT NULL,
  price DECIMAL(10,2) NOT NULL CHECK (price > 0),
  total_quantity INT NOT NULL CHECK (total_quantity > 0),
  available_quantity INT NOT NULL CHECK (available_quantity >= 0),
  FOREIGN KEY (event_id) REFERENCES events(event_id) ON DELETE CASCADE
);

-- 7. BOOKINGS
CREATE TABLE IF NOT EXISTS bookings (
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
CREATE TABLE IF NOT EXISTS payments (
  payment_id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL UNIQUE,
  amount DECIMAL(10,2) NOT NULL,
  payment_method VARCHAR(50) NOT NULL DEFAULT 'card',
  payment_status ENUM('pending', 'completed', 'failed') NOT NULL DEFAULT 'pending',
  paid_at DATETIME NULL,
  FOREIGN KEY (booking_id) REFERENCES bookings(booking_id) ON DELETE CASCADE
);

-- 9. TICKETS
CREATE TABLE IF NOT EXISTS tickets (
  ticket_id INT AUTO_INCREMENT PRIMARY KEY,
  booking_id INT NOT NULL,
  ticket_code VARCHAR(64) NOT NULL UNIQUE,
  ticket_status ENUM('valid', 'used') NOT NULL DEFAULT 'valid',
  checked_in_at DATETIME NULL,
  ticket_url VARCHAR(255) NOT NULL,
  FOREIGN KEY (booking_id) REFERENCES bookings(booking_id) ON DELETE CASCADE
);

-- ==========================================
-- DEMO SEED DATA (Passwords are plain 'demo123' for easy demo; hashed in real prod)
-- ==========================================
INSERT INTO users (full_name, email, password, role) VALUES
('Alex Organizer', 'organizer@hypeup.com', 'demo123', 'organizer'),
('Jamie Customer', 'customer@hypeup.com', 'demo123', 'customer'),
('Sam Staff', 'staff@hypeup.com', 'demo123', 'staff');

INSERT INTO venues (venue_name, address, capacity) VALUES
('Neon Arena', '100 Downtown Blvd, Metro City', 5000),
('Skyline Amphitheater', '42 Harbor Way, Metro City', 2500);

INSERT INTO artists (artist_name, genre, biography, image_url) VALUES
('The Midnight Pulse', 'Synthwave', 'Electronic synthwave trio known for high-energy live visuals.', ''),
('Luna & The Echoes', 'Indie Pop', 'Dreamy indie pop band touring their latest album.', ''),
('DJ Nova', 'EDM', 'Festival headliner bringing bass and laser shows.', '');

INSERT INTO events (organizer_id, venue_id, event_name, description, event_date, event_time, poster_url, status) VALUES
(1, 1, 'NEON NIGHTS TOUR 2027', 'An electrifying night of synthwave and EDM under the lasers.', '2027-06-15', '20:00:00', '', 'published'),
(1, 2, 'SUNSET ECHOES LIVE', 'Open-air indie pop experience by the harbor.', '2027-07-22', '18:30:00', '', 'published');

INSERT INTO event_artists (event_id, artist_id) VALUES
(1, 1), (1, 3), (2, 2);

INSERT INTO ticket_types (event_id, category_name, price, total_quantity, available_quantity) VALUES
(1, 'General Admission', 49.00, 300, 300),
(1, 'VIP Front Row', 129.00, 50, 50),
(2, 'Lawn Pass', 35.00, 200, 200),
(2, 'Backstage Lounge', 150.00, 25, 25);
