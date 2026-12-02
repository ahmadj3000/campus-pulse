-- Campus Pulse schema (MySQL 8 / MariaDB 10.6+)
-- All timestamps are stored in UTC.

DROP TABLE IF EXISTS email_codes;
DROP TABLE IF EXISTS votes;
DROP TABLE IF EXISTS reports;
DROP TABLE IF EXISTS resources;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS users;

CREATE TABLE users (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name          VARCHAR(80)  NOT NULL,
  email         VARCHAR(160) NOT NULL,
  password_hash CHAR(60)     NOT NULL,
  role          ENUM('user','admin') NOT NULL DEFAULT 'user',
  email_verified TINYINT(1)  NOT NULL DEFAULT 0,   -- must verify the emailed code before signing in
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_users_email UNIQUE (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE resources (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(120) NOT NULL,
  category    ENUM('study_area','computer_lab','printer','cafeteria') NOT NULL,
  building    VARCHAR(80)  NOT NULL,
  description VARCHAR(500) NOT NULL DEFAULT '',
  capacity    INT UNSIGNED NULL,
  features    VARCHAR(255) NOT NULL DEFAULT '',   -- comma-separated feature tags
  is_active   TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT uq_resources_name_building UNIQUE (name, building),
  INDEX idx_resources_category (category),
  INDEX idx_resources_building (building)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE reports (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id        INT UNSIGNED NOT NULL,
  resource_id    INT UNSIGNED NOT NULL,
  condition_code VARCHAR(32)  NOT NULL,
  comment        VARCHAR(280) NULL,
  created_at     DATETIME NOT NULL,                 -- set by the server (UTC)
  is_hidden      TINYINT(1) NOT NULL DEFAULT 0,      -- moderation flag
  hidden_by      INT UNSIGNED NULL,
  CONSTRAINT fk_reports_user     FOREIGN KEY (user_id)     REFERENCES users(id)     ON DELETE CASCADE,
  CONSTRAINT fk_reports_resource FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE CASCADE,
  CONSTRAINT fk_reports_hidden_by FOREIGN KEY (hidden_by)  REFERENCES users(id)     ON DELETE SET NULL,
  INDEX idx_reports_resource_time (resource_id, created_at),
  INDEX idx_reports_user_resource_time (user_id, resource_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE votes (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  report_id  INT UNSIGNED NOT NULL,
  user_id    INT UNSIGNED NOT NULL,
  vote       ENUM('confirm','dispute') NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_votes_report FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE CASCADE,
  CONSTRAINT fk_votes_user   FOREIGN KEY (user_id)   REFERENCES users(id)   ON DELETE CASCADE,
  -- one active vote per user per report (changing a vote updates this row)
  CONSTRAINT uq_votes_user_report UNIQUE (user_id, report_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- One-time email verification codes (only a SHA-256 hash is stored)
CREATE TABLE email_codes (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     INT UNSIGNED NOT NULL,
  code_hash   CHAR(64)     NOT NULL,
  expires_at  DATETIME     NOT NULL,
  attempts    TINYINT UNSIGNED NOT NULL DEFAULT 0,
  created_at  DATETIME     NOT NULL,
  consumed_at DATETIME     NULL,
  CONSTRAINT fk_email_codes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_email_codes_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Server-side session store (used by express-mysql-session)
CREATE TABLE sessions (
  session_id VARCHAR(128) NOT NULL PRIMARY KEY,
  expires    INT UNSIGNED NOT NULL,
  data       MEDIUMTEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
