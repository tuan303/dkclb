// Nền lưu trữ MySQL cho NSHM Clubs.
//
// Hiện thực đúng bộ phương thức mà server.mjs yêu cầu ở một backend, nên toàn bộ
// nghiệp vụ dùng lại không sửa gì. Khác biệt đáng kể so với Firestore:
//   - Giữ chỗ khi đăng ký dùng giao dịch với SELECT ... FOR UPDATE trên dòng lớp,
//     nên số chỗ luôn tính từ dữ liệu thật, không cần bảng đếm riêng.
//   - Không có hạn ngạch đọc/ghi theo ngày.
import { createPool } from "mysql2/promise";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { planDirectoryWrites } from "./directory-plan.mjs";
import { ACTIVE_REGISTRATION_STATUSES, DOI_LOP_DUOC, PENDING_SEAT_SQL, SEAT_HOLDING_STATUSES, SEAT_HOLDING_SQL, STATUS, holdsSeat } from "./registration-status.mjs";
import { CONFLICT_AT_COMMIT, intervalsOverlap } from "./schedule-conflict.mjs";
import { createFieldCrypto } from "./field-crypto.mjs";
import { cheSdt, lapKeHoachSua, lapKeHoachThem } from "./lien-he-phu-huynh.mjs";

// Hai danh sách khác nhau, đừng gộp lại: một cái đếm CHỖ trong lớp, một cái đếm
// ĐƠN của học sinh. Gộp lại là chuyện đã từng suýt xảy ra và hậu quả đo được.
const ACTIVE_STATUSES = SEAT_HOLDING_STATUSES;

function createHttpError(status, code, message, details) {
  const error = new Error(message);
  Object.assign(error, { status, code, details, expose: true });
  return error;
}

function storeError(message, cause) {
  const error = new Error(message, { cause });
  error.code = "MYSQL_CONFIGURATION_ERROR";
  return error;
}

const toBool = (value) => value === 1 || value === true;
const toInt = (value) => Number(value || 0);
const jsonArray = (value) => (Array.isArray(value) ? value : typeof value === "string" ? JSON.parse(value || "[]") : []);
const jsonOrNull = (value) => (value === null || value === undefined ? null : typeof value === "string" ? JSON.parse(value) : value);

// server.mjs đọc tài khoản theo tên cột snake_case, giống hệt hàng trả về của MySQL,
// nên chỉ cần chuẩn hóa vài trường có thể null và giải mã phần thông tin cá nhân.
function asServerUser(row, crypto) {
  if (!row) return null;
  return {
    ...row,
    account: crypto.decrypt(row.account),
    display_name: crypto.decrypt(row.display_name),
    activation_code: crypto.decrypt(row.activation_code),
    password_salt: row.password_salt || null,
    password_hash: row.password_hash || null,
    microsoft_object_id: row.microsoft_object_id || null,
    locked_until: row.locked_until || null,
  };
}

function normalizeCatalogRow(row) {
  return {
    id: row.id,
    clubId: row.club_id,
    code: row.code,
    name: row.name,
    className: row.class_name || "",
    category: row.category,
    description: row.description || "",
    emoji: row.emoji || "🎯",
    visual: row.visual || "life",
    grades: jsonArray(row.club_grades),
    classGrades: jsonArray(row.class_grades),
    clubSortOrder: toInt(row.club_sort_order),
    sortOrder: toInt(row.sort_order),
    periodId: row.period_id,
    dayOfWeek: toInt(row.day_of_week),
    startTime: row.start_time,
    endTime: row.end_time,
    scheduleLabel: row.schedule_label,
    room: row.room,
    teacher: row.teacher,
    teacherPhone: row.teacher_phone || "",
    capacity: toInt(row.capacity),
    minCapacity: toInt(row.min_capacity),
    enrolledBase: toInt(row.enrolled_base),
    fee: toInt(row.fee),
    hocLieu: toInt(row.hoc_lieu),
    soBuoi: toInt(row.so_buoi),
    dangTuyen: toBool(row.dang_tuyen),
    nguongSapDu: toInt(row.nguong_sap_du),
    waitlistEnabled: toBool(row.waitlist_enabled),
    active: toBool(row.active),
  };
}

const CATALOG_SELECT = `SELECT cc.id, cc.club_id, c.code, c.name, cc.name AS class_name, cc.teacher_phone, c.category, c.description,
    c.emoji, c.visual, c.grades AS club_grades, cc.grades AS class_grades, c.sort_order AS club_sort_order,
    cc.sort_order, cc.period_id, cc.day_of_week, cc.start_time, cc.end_time, cc.schedule_label, cc.room,
    cc.teacher, cc.capacity, cc.min_capacity, cc.enrolled_base, cc.fee, cc.hoc_lieu, cc.so_buoi, cc.dang_tuyen,
    cc.nguong_sap_du, cc.waitlist_enabled, cc.active
  FROM club_classes cc JOIN clubs c ON c.id = cc.club_id`;

// Mỗi nhóm dữ liệu xuất ra đúng hình dạng chung của bản sao lưu, không phụ thuộc nền lưu trữ.
const EXPORT_QUERIES = {
  users: {
    sql: `SELECT id, account, display_name, email, role, password_salt, password_hash, activation_code, auth_provider,
      microsoft_object_id, must_change_password, login_failures, locked_until, active, created_at FROM users`,
    // Bản sao lưu chứa dữ liệu đã giải mã, để nạp được sang hệ thống dùng khóa khác.
    // Bản thân tệp sao lưu được bảo vệ bằng mật khẩu riêng khi tải về.
    map: (row, crypto) => ({
      id: row.id, account: crypto.decrypt(row.account),
      accountLower: String(crypto.decrypt(row.account) || "").toLowerCase(),
      displayName: crypto.decrypt(row.display_name), email: crypto.decrypt(row.email) || null,
      role: row.role, passwordSalt: row.password_salt || null, passwordHash: row.password_hash || null,
      activationCode: crypto.decrypt(row.activation_code),
      authProvider: row.auth_provider, microsoftObjectId: row.microsoft_object_id || null,
      mustChangePassword: toBool(row.must_change_password), loginFailures: toInt(row.login_failures),
      lockedUntil: row.locked_until || null, active: toBool(row.active), createdAt: row.created_at,
    }),
  },
  students: {
    sql: "SELECT id, code, name, date_of_birth, grade, homeroom, level, status FROM students",
    map: (row, crypto) => ({
      id: row.id, code: crypto.decrypt(row.code), name: crypto.decrypt(row.name),
      dateOfBirth: crypto.decrypt(row.date_of_birth) || null,
      grade: toInt(row.grade), homeroom: row.homeroom, level: row.level, status: row.status,
    }),
  },
  parentStudents: {
    sql: `SELECT CONCAT(parent_user_id, '_', student_id) AS id, parent_user_id, student_id, relationship
      FROM parent_students`,
    map: (row) => ({ id: row.id, parentUserId: row.parent_user_id, studentId: row.student_id, relationship: row.relationship }),
  },
  registrationPeriods: {
    sql: `SELECT id, name, school_year, term, open_at, close_at, status, max_clubs_per_student, note, updated_at
      FROM registration_periods`,
    map: (row) => ({
      id: row.id, name: row.name, schoolYear: row.school_year, term: row.term, openAt: row.open_at,
      closeAt: row.close_at, status: row.status, maxClubsPerStudent: toInt(row.max_clubs_per_student) || 3,
      note: row.note || "", updatedAt: row.updated_at || null,
    }),
  },
  khaoSat: {
    sql: "SELECT id, class_id, period_id, period_sau, class_id_sau, si_so_toi_thieu, si_so_toi_da, mo_luc, dong_luc, trang_thai, ket_cuc, quyet_dinh_luc, ghi_chu, created_at, updated_at FROM khao_sat",
    map: (row) => ({
      id: row.id, classId: row.class_id, periodId: row.period_id, periodSau: row.period_sau || null,
      classIdSau: row.class_id_sau || null, siSoToiThieu: toInt(row.si_so_toi_thieu), siSoToiDa: toInt(row.si_so_toi_da),
      moLuc: row.mo_luc || null, dongLuc: row.dong_luc || null, trangThai: row.trang_thai,
      ketCuc: row.ket_cuc, quyetDinhLuc: row.quyet_dinh_luc || null, ghiChu: row.ghi_chu || "",
      createdAt: row.created_at, updatedAt: row.updated_at,
    }),
  },
  khaoSatTraLoi: {
    sql: "SELECT id, khao_sat_id, student_id, registration_id, parent_user_id, tra_loi, ghi_chu, luc FROM khao_sat_tra_loi",
    map: (row) => ({
      id: row.id, khaoSatId: row.khao_sat_id, studentId: row.student_id,
      registrationId: row.registration_id || null, parentUserId: row.parent_user_id || null,
      traLoi: row.tra_loi, ghiChu: row.ghi_chu || "", luc: row.luc,
    }),
  },
  clubCategories: {
    sql: "SELECT id, name, name_key, emoji, sort_order, active, updated_at FROM club_categories",
    map: (row) => ({
      id: row.id, name: row.name, nameKey: row.name_key, emoji: row.emoji || "",
      sortOrder: toInt(row.sort_order), active: toBool(row.active), updatedAt: row.updated_at,
    }),
  },
  clubs: {
    sql: "SELECT id, code, name, category, description, emoji, visual, grades, sort_order, active FROM clubs",
    map: (row) => ({
      id: row.id, code: row.code, name: row.name, category: row.category, description: row.description || "",
      emoji: row.emoji || "", visual: row.visual, grades: jsonArray(row.grades),
      sortOrder: toInt(row.sort_order), active: toBool(row.active),
    }),
  },
  clubClasses: {
    sql: `SELECT id, club_id, period_id, name, code, day_of_week, start_time, end_time, schedule_label, grades, room, teacher_phone,
      teacher, capacity, min_capacity, enrolled_base, fee, hoc_lieu, so_buoi, dang_tuyen, nguong_sap_du,
      waitlist_enabled, sort_order, active FROM club_classes`,
    map: (row) => ({
      id: row.id, clubId: row.club_id, periodId: row.period_id, name: row.name || "", code: row.code || "",
      teacherPhone: row.teacher_phone || "",
      dayOfWeek: toInt(row.day_of_week), startTime: row.start_time, endTime: row.end_time,
      scheduleLabel: row.schedule_label, grades: jsonArray(row.grades), room: row.room, teacher: row.teacher,
      capacity: toInt(row.capacity), minCapacity: toInt(row.min_capacity), enrolledBase: toInt(row.enrolled_base),
      fee: toInt(row.fee), hocLieu: toInt(row.hoc_lieu), soBuoi: toInt(row.so_buoi), dangTuyen: toBool(row.dang_tuyen),
      nguongSapDu: toInt(row.nguong_sap_du), waitlistEnabled: toBool(row.waitlist_enabled), sortOrder: toInt(row.sort_order),
      active: toBool(row.active),
    }),
  },
  registrations: {
    sql: `SELECT r.id, r.group_id, r.student_id, r.parent_user_id, r.class_id, r.period_id, r.status,
      r.fee_snapshot, r.fee_paid, r.schedule_snapshot, r.terms_accepted_at, r.created_at, r.updated_at,
      cc.club_id, cc.day_of_week, cc.start_time, cc.end_time
      FROM registrations r LEFT JOIN club_classes cc ON cc.id = r.class_id`,
    map: (row) => ({
      id: row.id, groupId: row.group_id, studentId: row.student_id, parentUserId: row.parent_user_id,
      classId: row.class_id, clubId: row.club_id || null, periodId: row.period_id || null, status: row.status,
      feeSnapshot: toInt(row.fee_snapshot), feePaid: toInt(row.fee_paid) === 1,
      scheduleSnapshot: row.schedule_snapshot,
      termsAcceptedAt: row.terms_accepted_at || null, createdAt: row.created_at, updatedAt: row.updated_at,
      dayOfWeek: row.day_of_week === null ? null : toInt(row.day_of_week),
      startTime: row.start_time || null, endTime: row.end_time || null,
    }),
  },
  supportRequests: {
    sql: "SELECT id, parent_user_id, registration_id, topic, message, status, created_at FROM support_requests",
    map: (row) => ({
      id: row.id, parentUserId: row.parent_user_id, registrationId: row.registration_id || null,
      topic: row.topic, message: row.message, status: row.status, createdAt: row.created_at,
    }),
  },
  auditLogs: {
    sql: `SELECT id, actor_user_id, action, entity_type, entity_id, before_json, after_json, reason, created_at
      FROM audit_logs`,
    map: (row) => ({
      id: row.id, actorUserId: row.actor_user_id || null, action: row.action, entityType: row.entity_type,
      entityId: row.entity_id, before: jsonOrNull(row.before_json), after: jsonOrNull(row.after_json),
      reason: row.reason || null, createdAt: row.created_at,
    }),
  },
  // Số chỗ ở MySQL luôn tính từ dữ liệu thật nên không có bảng riêng; xuất ra để
  // bản sao lưu giữ đủ hình dạng chung với các nền khác.
  classCounters: {
    sql: `SELECT cc.id, cc.enrolled_base + COALESCE(SUM(CASE WHEN r.status IN (${SEAT_HOLDING_SQL})
      THEN 1 ELSE 0 END), 0) AS enrolled
      FROM club_classes cc LEFT JOIN registrations r ON r.class_id = cc.id
      GROUP BY cc.id, cc.enrolled_base`,
    map: (row) => ({ id: row.id, classId: row.id, enrolledCount: toInt(row.enrolled), updatedAt: new Date().toISOString() }),
  },
};

export async function createMysqlStore({ url, seed = null, encryptionKey, schemaPath = new URL("./mysql-schema.sql", import.meta.url) }) {
  // Khóa là bắt buộc: không có trạng thái nửa vời "tưởng là đã mã hóa".
  const crypto = createFieldCrypto(encryptionKey);
  let pool;
  try {
    pool = createPool({
      uri: url,
      connectionLimit: 10,
      waitForConnections: true,
      charset: "utf8mb4",
      timezone: "Z",
      supportBigNumbers: true,
    });
    await pool.query("SELECT 1");
  } catch (error) {
    throw storeError("Không kết nối được MySQL. Hãy kiểm tra MYSQL_URL, dịch vụ MySQL và quyền của tài khoản.", error);
  }

  const query = async (sql, params = []) => (await pool.query(sql, params))[0];
  const first = async (sql, params = []) => (await query(sql, params))[0] || null;

  async function withTransaction(work) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await work(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally {
      connection.release();
    }
  }

  async function applySchema() {
    // Bỏ hết dòng chú thích TRƯỚC khi tách câu lệnh. Chú thích tiếng Việt có thể
    // chứa dấu chấm phẩy, tách trước thì câu lệnh bị cắt đôi và có bảng bị bỏ qua.
    const sql = (await readFile(schemaPath, "utf8")).replace(/^[ \t]*--.*$/gm, "");
    const statements = sql.split(";").map((statement) => statement.trim()).filter(Boolean);
    if (!statements.length) throw storeError("Tệp schema MySQL rỗng hoặc không đọc được.");
    for (const statement of statements) await pool.query(statement);

    // Kiểm lại: thiếu bảng nào thì dừng ngay thay vì để lỗi lộ ra ở một truy vấn ngẫu nhiên sau này.
    const expected = ["users", "students", "parent_students", "registration_periods", "clubs",
      "club_categories", "club_classes", "khao_sat", "khao_sat_tra_loi",
      "registrations", "support_requests", "sessions", "oauth_states", "audit_logs"];
    const [tables] = await pool.query("SHOW TABLES");
    const present = new Set(tables.map((row) => String(Object.values(row)[0])));
    const missing = expected.filter((table) => !present.has(table));
    if (missing.length) throw storeError(`Schema MySQL thiếu bảng: ${missing.join(", ")}.`);
  }
  // Khởi tạo hỏng mà không đóng pool là mỗi lần thử lại rò một kết nối, giữ tới
  // hết wait_timeout. Kho dữ liệu khởi tạo lười nên mỗi request lỗi lại thử lại
  // một lần — đủ để làm cạn max_connections của MySQL.
  try {
    await applySchema();
  } catch (error) {
    await pool.end().catch(() => {});
    throw error;
  }

  // Bảng đã tồn tại trên máy chủ thì CREATE TABLE IF NOT EXISTS không làm gì cả,
  // nên cột thêm sau này phải được vá riêng. Idempotent: chạy lại bao nhiêu lần
  // cũng không sao.
  async function ensureColumns() {
    await pool.query("SET SESSION lock_wait_timeout = 10").catch(() => {});
    const wanted = [
      ["users", "last_login_at", "VARCHAR(32) NULL"],
      // Email là dữ liệu cá nhân nên mã hóa từng trường như account. KHÔNG chỉ mục
      // mù (không có luồng nào tra theo email) và TUYỆT ĐỐI không UNIQUE: hai vợ
      // chồng khai chung một email là chuyện thường.
      ["users", "email", "VARCHAR(512) NULL"],
      ["registrations", "fee_paid", "TINYINT(1) NOT NULL DEFAULT 0"],
      // Yêu cầu giáo vụ 11/09/2026: học liệu tách khỏi học phí, số buổi, dừng tuyển,
      // và ngưỡng báo "Sắp đủ" thay cho số chỗ còn lại ở phía phụ huynh.
      ["club_classes", "hoc_lieu", "INT NOT NULL DEFAULT 0"],
      ["club_classes", "so_buoi", "INT NOT NULL DEFAULT 0"],
      ["club_classes", "dang_tuyen", "TINYINT(1) NOT NULL DEFAULT 1"],
      ["club_classes", "nguong_sap_du", "INT NOT NULL DEFAULT 3"],
      ["club_classes", "code", "VARCHAR(64) NOT NULL DEFAULT ''"],
      ["club_classes", "teacher_phone", "VARCHAR(40) NOT NULL DEFAULT ''"],
    ];
    for (const [table, column, definition] of wanted) {
      const [rows] = await pool.query(
        `SELECT COUNT(*) AS n FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?`,
        [table, column],
      );
      if (Number(rows[0]?.n || 0) === 0) {
        await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
      }
    }
  }
  try {
    await ensureColumns();
  } catch (error) {
    await pool.end().catch(() => {});
    throw error;
  }

  const auditId = () => `audit_${randomBytes(10).toString("hex")}`;

  // Màn Thông tin học sinh: một hàng học sinh / tài khoản phụ huynh đã giải mã.
  const hangHocSinhLienHe = (row) => ({
    id: row.id, code: crypto.decrypt(row.code), name: crypto.decrypt(row.name), grade: toInt(row.grade),
    homeroom: row.homeroom, level: row.level, status: row.status,
  });
  const hangPhuHuynhLienHe = (row) => ({
    id: row.id, account: crypto.decrypt(row.account), displayName: crypto.decrypt(row.display_name),
    email: crypto.decrypt(row.email) || null, active: toBool(row.active),
    daKichHoat: !(toBool(row.must_change_password) && !row.password_hash),
  });

  async function insertAudit(connection, entry) {
    await (connection || pool).query(
      `INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, before_json, after_json, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.id || auditId(), entry.actorUserId || null, entry.action, entry.entityType, String(entry.entityId),
        entry.before === undefined || entry.before === null ? null : JSON.stringify(entry.before),
        entry.after === undefined || entry.after === null ? null : JSON.stringify(entry.after),
        entry.reason || null, entry.createdAt,
      ],
    );
  }

  async function seedIfEmpty() {
    if (!seed) return;
    const existing = await first("SELECT COUNT(*) AS total FROM registration_periods");
    if (toInt(existing.total) > 0) return;
    await withTransaction(async (connection) => {
      for (const period of seed.periods || []) {
        await connection.query(
          `INSERT INTO registration_periods (id, name, school_year, term, open_at, close_at, status, max_clubs_per_student, note, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [period.id, period.name, period.schoolYear, period.term, period.openAt, period.closeAt,
            period.status, period.maxClubsPerStudent || 3, period.note || "", period.updatedAt || null],
        );
      }
      for (const user of seed.users || []) {
        await connection.query(
          `INSERT INTO users (id, account, account_index, display_name, role, password_salt, password_hash,
            activation_code, auth_provider, must_change_password, login_failures, active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)`,
          [user.id, crypto.encrypt(user.account), crypto.blindIndex(user.account),
            crypto.encrypt(user.displayName), user.role,
            user.passwordSalt || null, user.passwordHash || null, crypto.encrypt(user.activationCode || null),
            user.authProvider || "local", user.mustChangePassword ? 1 : 0, user.createdAt],
        );
      }
      for (const student of seed.students || []) {
        await connection.query(
          `INSERT INTO students (id, code, code_index, name, date_of_birth, grade, homeroom, level, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
          [student.id, crypto.encrypt(student.code), crypto.blindIndex(student.code),
            crypto.encrypt(student.name), crypto.encrypt(student.dateOfBirth),
            student.grade, student.homeroom, student.level],
        );
      }
      for (const link of seed.parentStudents || []) {
        await connection.query(
          "INSERT INTO parent_students (parent_user_id, student_id, relationship) VALUES (?, ?, ?)",
          [link.parentUserId, link.studentId, link.relationship],
        );
      }
      for (const club of seed.clubs || []) {
        await connection.query(
          "INSERT INTO clubs (id, code, name, category, description, emoji, visual, grades, sort_order, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)",
          [club.id, club.code, club.name, club.category, club.description, club.emoji, club.visual,
            JSON.stringify(club.grades || []), toInt(club.sortOrder)],
        );
      }
      for (const clubClass of seed.classes || []) {
        await connection.query(
          `INSERT INTO club_classes (id, club_id, period_id, name, day_of_week, start_time, end_time, schedule_label,
            grades, room, teacher, capacity, min_capacity, enrolled_base, fee, waitlist_enabled, sort_order, active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [clubClass.id, clubClass.clubId, clubClass.periodId, clubClass.name || "", clubClass.dayOfWeek,
            clubClass.startTime, clubClass.endTime, clubClass.scheduleLabel, JSON.stringify(clubClass.grades || []),
            clubClass.room, clubClass.teacher, clubClass.capacity, toInt(clubClass.minCapacity),
            toInt(clubClass.enrolledBase), clubClass.fee, clubClass.waitlistEnabled === false ? 0 : 1, toInt(clubClass.sortOrder)],
        );
      }
      for (const registration of seed.registrations || []) {
        await connection.query(
          `INSERT INTO registrations (id, group_id, student_id, parent_user_id, class_id, period_id, status,
            fee_snapshot, schedule_snapshot, terms_accepted_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [registration.id, registration.groupId, registration.studentId, registration.parentUserId,
            registration.classId, registration.periodId || null, registration.status, registration.feeSnapshot,
            registration.scheduleSnapshot, registration.termsAcceptedAt || null, registration.createdAt, registration.updatedAt],
        );
      }
    });
  }
  /**
   * Tạo đơn bên trong một giao dịch đã mở. Dùng chung cho đăng ký thường và đổi lớp,
   * để hai đường không bao giờ kiểm khác nhau.
   */
  async function taoDonTrongGiaoDich(connection, { actorUserId, studentId, groupId, periodId = null, clubs: selectedClubs, registrationIds, taoMaDon, timestamp }) {
    // Khóa dòng lớp trước khi đếm chỗ: hai phụ huynh cùng giành chỗ cuối thì
    // người sau phải nhìn thấy chỗ người trước vừa giữ.
    const classIds = selectedClubs.map((club) => club.id);
    const [lockedClasses] = await connection.query(
      "SELECT id, capacity, enrolled_base, waitlist_enabled, dang_tuyen FROM club_classes WHERE id IN (?) FOR UPDATE",
      [classIds],
    );
    const lockedById = new Map(lockedClasses.map((row) => [row.id, row]));

    const [existingRows] = await connection.query(
      `SELECT r.class_id, cc.club_id, cc.day_of_week, cc.start_time, cc.end_time
       FROM registrations r JOIN club_classes cc ON cc.id = r.class_id
       WHERE r.student_id = ? AND r.status IN (?)`,
      [studentId, ACTIVE_REGISTRATION_STATUSES],
    );
    for (const club of selectedClubs) {
      for (const current of existingRows) {
        if (current.class_id === club.id) {
          throw createHttpError(422, "VALIDATION_FAILED", `${club.name} đã có trong đăng ký hiện tại.`,
            [{ type: "duplicate", clubId: club.id, message: `${club.name} đã có trong đăng ký hiện tại.` }]);
        }
        const overlaps = intervalsOverlap(club, {
          dayOfWeek: current.day_of_week, startTime: current.start_time, endTime: current.end_time,
        });
        if (overlaps) {
          const message = CONFLICT_AT_COMMIT(club.name);
          throw createHttpError(422, "VALIDATION_FAILED", message, [{ type: "conflict", clubId: club.id, message }]);
        }
      }
    }

    const [countRows] = await connection.query(
      `SELECT class_id, COUNT(*) AS active_count FROM registrations
       WHERE class_id IN (?) AND status IN (?) GROUP BY class_id`,
      [classIds, ACTIVE_STATUSES],
    );
    const activeByClass = new Map(countRows.map((row) => [row.class_id, toInt(row.active_count)]));

    // Mã đơn phải chắc chắn chưa có, kiểm ngay trong giao dịch này. Xem chú
    // thích ở maDonConTrong trong server.mjs: đụng trùng mã là phụ huynh nhận
    // lỗi hệ thống, mà mã cũ chỉ có 65.536 giá trị mỗi ngày.
    const maConTrong = async (maDeXuat) => {
      let ma = maDeXuat;
      for (let lan = 0; lan < 8; lan += 1) {
        const [co] = await connection.query("SELECT 1 FROM registrations WHERE id = ? LIMIT 1", [ma]);
        if (!co.length) return ma;
        ma = typeof taoMaDon === "function" ? taoMaDon() : `${ma}X`;
      }
      throw createHttpError(500, "REGISTRATION_ID_EXHAUSTED", "Không sinh được mã đơn mới. Vui lòng thử lại.");
    };

    const created = [];
    for (const [index, club] of selectedClubs.entries()) {
      const locked = lockedById.get(club.id);
      if (!locked) throw createHttpError(404, "CLUB_NOT_FOUND", "Có lớp không còn tồn tại hoặc đã bị ẩn.");
      if (!toBool(locked.dang_tuyen)) {
        const message = `${club.name}${club.className ? ` · ${club.className}` : ""} đã dừng tuyển.`;
        throw createHttpError(422, "VALIDATION_FAILED", message, [{ type: "dung-tuyen", clubId: club.id, message }]);
      }
      const taken = toInt(locked.enrolled_base) + (activeByClass.get(club.id) || 0);
      const status = taken >= toInt(locked.capacity) ? "waitlist" : "payment";
      const registrationId = await maConTrong(registrationIds[index]);
      await connection.query(
        `INSERT INTO registrations (id, group_id, student_id, parent_user_id, class_id, period_id, status,
          fee_snapshot, schedule_snapshot, terms_accepted_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [registrationId, groupId, studentId, actorUserId, club.id, periodId || club.periodId || null, status,
          toInt(club.fee) + toInt(club.hocLieu), club.schedule, timestamp, timestamp, timestamp],
      );
      if (status !== "waitlist") activeByClass.set(club.id, (activeByClass.get(club.id) || 0) + 1);
      await insertAudit(connection, {
        actorUserId, action: "CREATE_REGISTRATION", entityType: "registration", entityId: registrationId,
        after: { status, clubId: club.id, studentId }, createdAt: timestamp,
      });
      created.push({ id: registrationId, status, clubId: club.id });
    }
    return created;
  }

  await seedIfEmpty();

  return {
    kind: "mysql",

    async close() {
      await pool.end();
    },

    /* ---------- Danh tính và phiên làm việc ---------- */

    async getUserByAccount(account) {
      const row = await first("SELECT * FROM users WHERE account_index = ? AND active = 1 LIMIT 1", [crypto.blindIndex(account)]);
      return asServerUser(row, crypto);
    },

    async findAccount(account) {
      const row = await first("SELECT * FROM users WHERE account_index = ? LIMIT 1", [crypto.blindIndex(account)]);
      return asServerUser(row, crypto);
    },

    async recordLoginFailure(userId, failures, lockedUntil) {
      await query("UPDATE users SET login_failures = ?, locked_until = ? WHERE id = ?", [toInt(failures), lockedUntil || null, userId]);
    },

    async resetLoginFailures(userId) {
      await query("UPDATE users SET login_failures = 0, locked_until = NULL WHERE id = ?", [userId]);
    },

    async createSession({ token, userId, expiresAt, createdAt }) {
      await query("DELETE FROM sessions WHERE expires_at <= ?", [createdAt]);
      await query("INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)", [token, userId, expiresAt, createdAt]);
    },

    async getSessionUser(token, now) {
      const row = await first(
        `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token = ? AND s.expires_at > ? AND u.active = 1 LIMIT 1`,
        [token, now],
      );
      return asServerUser(row, crypto);
    },

    async deleteSession(token) {
      await query("DELETE FROM sessions WHERE token = ?", [token]);
    },

    async saveOauthState({ state, nonce, codeVerifier, expiresAt, createdAt }) {
      await query("DELETE FROM oauth_states WHERE expires_at <= ?", [createdAt]);
      await query("INSERT INTO oauth_states (state, nonce, code_verifier, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
        [state, nonce, codeVerifier, expiresAt, createdAt]);
    },

    async consumeOauthState(state, now) {
      return withTransaction(async (connection) => {
        const [rows] = await connection.query("SELECT * FROM oauth_states WHERE state = ? FOR UPDATE", [state]);
        const row = rows[0];
        if (!row) return null;
        await connection.query("DELETE FROM oauth_states WHERE state = ?", [state]);
        return String(row.expires_at) > now
          ? { state: row.state, nonce: row.nonce, codeVerifier: row.code_verifier, expiresAt: row.expires_at }
          : null;
      });
    },

    /* ---------- Tài khoản nhà trường ---------- */

    // Chỉ TRA CỨU, không ghi gì. Đăng nhập Microsoft không còn là dịp tạo tài
    // khoản: trước đây bất kỳ ai thuộc miền của trường đăng nhập là tự có quyền
    // quản trị toàn phần, và vai trò đặt tay bị ép về 'admin' ở mỗi lần đăng nhập.
    async findSchoolUserForLogin({ objectId, email }) {
      const row = await first(
        "SELECT * FROM users WHERE microsoft_object_id = ? OR account_index = ? LIMIT 1",
        [objectId || null, crypto.blindIndex(email)],
      );
      return asServerUser(row, crypto);
    },

    // KHÔNG đụng tới role và active. Đăng nhập là xác minh danh tính, không phải
    // dịp cấp quyền — đó chính là lỗi của upsertMicrosoftUser cũ.
    async linkMicrosoftLogin({ userId, identity, timestamp }) {
      await query(
        `UPDATE users SET display_name = ?, auth_provider = 'microsoft', microsoft_object_id = ?,
          must_change_password = 0, login_failures = 0, locked_until = NULL, last_login_at = ?
         WHERE id = ?`,
        [crypto.encrypt(identity.name), identity.objectId || null, timestamp, userId],
      );
      return asServerUser(await first("SELECT * FROM users WHERE id = ?", [userId]), crypto);
    },

    async createSchoolUser({ id, account, displayName, role, password, timestamp, objectId = null, active = true }) {
      await query(
        `INSERT INTO users (id, account, account_index, display_name, role, password_salt, password_hash,
          auth_provider, microsoft_object_id, must_change_password, login_failures, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'microsoft', ?, 0, 0, ?, ?)`,
        [id, crypto.encrypt(account), crypto.blindIndex(account), crypto.encrypt(displayName), role,
          password.salt, password.hash, objectId, active ? 1 : 0, timestamp],
      );
      return asServerUser(await first("SELECT * FROM users WHERE id = ?", [id]), crypto);
    },

    // account và display_name được mã hoá nên không tìm kiếm bằng SQL LIKE được;
    // phải giải mã rồi lọc. Chấp nhận được vì đây là vài chục tài khoản nhân sự,
    // không phải bảng phụ huynh hàng nghìn dòng.
    async listSchoolUsers() {
      const rows = await query("SELECT * FROM users WHERE role <> 'parent' ORDER BY created_at ASC");
      return rows.map((row) => asServerUser(row, crypto));
    },

    async getUserById(userId) {
      return asServerUser(await first("SELECT * FROM users WHERE id = ? LIMIT 1", [userId]), crypto);
    },

    async setSchoolUserDisplayName(userId, displayName) {
      await query("UPDATE users SET display_name = ? WHERE id = ? AND role <> 'parent'", [crypto.encrypt(displayName), userId]);
      return asServerUser(await first("SELECT * FROM users WHERE id = ?", [userId]), crypto);
    },

    // Đổi email đăng nhập: ghi account VÀ account_index cùng lúc, gỡ liên kết Microsoft và
    // cắt phiên — xem setSchoolUserAccount trong server.mjs.
    async setSchoolUserAccount(userId, account) {
      try {
        await query(
          `UPDATE users SET account = ?, account_index = ?, microsoft_object_id = NULL, last_login_at = NULL
           WHERE id = ? AND role <> 'parent'`,
          [crypto.encrypt(account), crypto.blindIndex(account), userId],
        );
      } catch (error) {
        if (error?.code === "ER_DUP_ENTRY") throw createHttpError(409, "TAI_KHOAN_DA_TON_TAI", "Email này đã có tài khoản trong hệ thống.");
        throw error;
      }
      await query("DELETE FROM sessions WHERE user_id = ?", [userId]);
      return asServerUser(await first("SELECT * FROM users WHERE id = ?", [userId]), crypto);
    },

    async setSchoolUserRole(userId, role) {
      await query("UPDATE users SET role = ? WHERE id = ? AND role <> 'parent'", [role, userId]);
      return asServerUser(await first("SELECT * FROM users WHERE id = ?", [userId]), crypto);
    },

    // Không xoá cứng bao giờ: nhật ký thao tác trỏ tới actor_user_id, xoá bản ghi
    // là mất dấu vết ai đã làm gì.
    async setSchoolUserActive(userId, active) {
      await query("UPDATE users SET active = ? WHERE id = ? AND role <> 'parent'", [active ? 1 : 0, userId]);
      if (!active) await query("DELETE FROM sessions WHERE user_id = ?", [userId]);
      return asServerUser(await first("SELECT * FROM users WHERE id = ?", [userId]), crypto);
    },

    async updatePassword(userId, password) {
      // Đặt mật khẩu riêng xong là mã kích hoạt hết hiệu lực ngay.
      await query(
        `UPDATE users SET password_salt = ?, password_hash = ?, activation_code = NULL,
          must_change_password = 0, login_failures = 0, locked_until = NULL WHERE id = ?`,
        [password.salt, password.hash, userId],
      );
      return asServerUser(await first("SELECT * FROM users WHERE id = ?", [userId]), crypto);
    },

    async countActiveStudents() {
      const row = await first("SELECT COUNT(*) AS n FROM students WHERE status = 'active'");
      return toInt(row?.n);
    },

    async listPendingActivations() {
      const rows = await query(
        `SELECT id, account, display_name, activation_code FROM users
         WHERE role = 'parent' AND must_change_password = 1 AND password_hash IS NULL`,
      );
      return rows
        .map((row) => ({
          id: row.id,
          account: crypto.decrypt(row.account),
          displayName: crypto.decrypt(row.display_name),
          activationCode: crypto.decrypt(row.activation_code),
        }))
        .sort((left, right) => String(left.account).localeCompare(String(right.account)));
    },

    async setActivationCode(userId, code) {
      await query(
        `UPDATE users SET password_salt = NULL, password_hash = NULL, activation_code = ?,
          must_change_password = 1, login_failures = 0, locked_until = NULL, active = 1 WHERE id = ?`,
        // code=null nghĩa là đưa về mật khẩu khởi tạo (số điện thoại), không phải cấp mã mới.
        [code === null ? null : crypto.encrypt(code), userId],
      );
    },

    async directorySummary() {
      const row = await first(`SELECT
        (SELECT COUNT(*) FROM users WHERE role = 'parent') AS parents,
        (SELECT COUNT(*) FROM students) AS students,
        (SELECT MAX(created_at) FROM audit_logs WHERE action = 'SYNC_STUDENT_DIRECTORY') AS lastSyncAt`);
      return { parents: toInt(row.parents), students: toInt(row.students), lastSyncAt: row.lastSyncAt || null };
    },

    /* ---------- Học sinh ---------- */

    async listStudentsByParent(parentUserId) {
      const rows = await query(
        `SELECT s.id, s.code, s.name, s.date_of_birth, s.grade, s.homeroom, s.level, ps.relationship
         FROM students s JOIN parent_students ps ON ps.student_id = s.id
         WHERE ps.parent_user_id = ? AND s.status = 'active'`,
        [parentUserId],
      );
      // Sắp xếp sau khi giải mã: cột tên trong cơ sở dữ liệu là chuỗi mã hóa nên
      // ORDER BY trên nó không cho ra thứ tự theo tên thật.
      return rows
        .map((row) => ({
          id: row.id, code: crypto.decrypt(row.code), name: crypto.decrypt(row.name),
          dateOfBirth: crypto.decrypt(row.date_of_birth), grade: toInt(row.grade),
          homeroom: row.homeroom, level: row.level, relationship: row.relationship,
        }))
        .sort((left, right) => left.grade - right.grade || String(left.name).localeCompare(String(right.name), "vi"));
    },

    async parentOwnsStudent(parentUserId, studentId) {
      const row = await first(
        `SELECT s.id, s.code, s.name, s.grade, s.homeroom, s.level, s.status FROM students s
         JOIN parent_students ps ON ps.student_id = s.id
         WHERE ps.parent_user_id = ? AND s.id = ? AND s.status = 'active' LIMIT 1`,
        [parentUserId, studentId],
      );
      return row ? { ...row, code: crypto.decrypt(row.code), name: crypto.decrypt(row.name), grade: toInt(row.grade) } : null;
    },

    /**
     * Toàn bộ danh bạ học sinh, dùng cho việc nhập hàng loạt.
     *
     * Nạp cả bảng chứ không tra từng em: tên học sinh được mã hoá nên không tra
     * ngược được, chỉ mã mới có chỉ mục mù — và một file Form vài trăm dòng tra
     * từng dòng là vài trăm lượt đi về cơ sở dữ liệu. 4.445 bản ghi nạp một lượt
     * là chuyện nhỏ, còn giải mã thì chỉ tốn vài phần nghìn giây mỗi bản.
     */
    async listAllStudents() {
      const rows = await query("SELECT id, code, name, grade, homeroom, level, status FROM students");
      return rows.map((row) => ({
        ...row, code: crypto.decrypt(row.code), name: crypto.decrypt(row.name), grade: toInt(row.grade),
      }));
    },

    /** Liên kết phụ huynh–học sinh, để đơn nhập vào gắn đúng phụ huynh. */
    async listAllParentLinks() {
      return query("SELECT parent_user_id AS parentUserId, student_id AS studentId, relationship FROM parent_students");
    },

    async getStudent(studentId) {
      const row = await first("SELECT id, code, name, grade, homeroom, level, status FROM students WHERE id = ? LIMIT 1", [studentId]);
      return row ? { ...row, code: crypto.decrypt(row.code), name: crypto.decrypt(row.name), grade: toInt(row.grade) } : null;
    },

    /* ---------- Thông tin học sinh: liên hệ phụ huynh (15/09/2026) ---------- */

    // Tên, mã, SĐT, email đều mã hoá nên không lọc bằng SQL được: nạp cả danh bạ, giải
    // mã rồi lọc ở Node (lien-he-phu-huynh.mjs). Màn này chỉ quản trị dùng, vài lượt một ngày.
    async listStudentContacts() {
      const [studentRows, links, parentRows] = await Promise.all([
        query("SELECT id, code, name, grade, homeroom, level, status FROM students"),
        query("SELECT parent_user_id AS parentUserId, student_id AS studentId, relationship FROM parent_students"),
        query(`SELECT id, account, display_name, email, active, must_change_password, password_hash
          FROM users WHERE role = 'parent'`),
      ]);
      return { students: studentRows.map(hangHocSinhLienHe), links, parents: parentRows.map(hangPhuHuynhLienHe) };
    },

    // Chi tiết một em: chỉ giải mã em đó, phụ huynh của em và các em dùng chung tài khoản.
    async lienHeCuaHocSinh(studentId) {
      const parentIds = [...new Set((await query("SELECT parent_user_id FROM parent_students WHERE student_id = ?", [studentId]))
        .map((row) => row.parent_user_id))];
      const links = parentIds.length
        ? await query(`SELECT parent_user_id AS parentUserId, student_id AS studentId, relationship FROM parent_students
            WHERE parent_user_id IN (?)`, [parentIds])
        : [];
      const studentIds = [...new Set([studentId, ...links.map((link) => link.studentId)])];
      const [studentRows, parentRows] = await Promise.all([
        query("SELECT id, code, name, grade, homeroom, level, status FROM students WHERE id IN (?)", [studentIds]),
        parentIds.length
          ? query(`SELECT id, account, display_name, email, active, must_change_password, password_hash
              FROM users WHERE role = 'parent' AND id IN (?)`, [parentIds])
          : [],
      ]);
      return { students: studentRows.map(hangHocSinhLienHe), links, parents: parentRows.map(hangPhuHuynhLienHe) };
    },

    // Bảng chỉ giữ chỉ mục mù nên phải băm từng số trong danh sách rồi đối chiếu.
    async locSoDaDoi(accounts) {
      if (!accounts.length) return [];
      const theoChiMuc = new Map(accounts.map((account) => [crypto.blindIndex(account), account]));
      const rows = await query("SELECT account_index FROM retired_parent_phones WHERE account_index IN (?)", [[...theoChiMuc.keys()]]);
      return rows.map((row) => theoChiMuc.get(row.account_index)).filter(Boolean);
    },

    // Đổi số là ghi account VÀ account_index cùng lúc: lệch nhau một bên là tài khoản
    // không ai đăng nhập được (tra theo chỉ mục) hoặc hiện sai số ở mọi màn hình.
    async capNhatLienHePhuHuynh({ userId, thayDoi, saiNguoi, actorUserId, timestamp }) {
      try {
        return await withTransaction(async (connection) => {
          const [rows] = await connection.query(
            "SELECT id, role, account, account_index, email, display_name FROM users WHERE id = ? FOR UPDATE", [userId]);
          const row = rows[0];
          const hienTai = row && {
            id: row.id, role: row.role, account: crypto.decrypt(row.account),
            email: crypto.decrypt(row.email) || null, displayName: crypto.decrypt(row.display_name),
          };
          let trung = null;
          if (hienTai && thayDoi.account !== undefined && thayDoi.account !== hienTai.account) {
            const [khac] = await connection.query(
              "SELECT id, role FROM users WHERE account_index = ? AND id <> ? LIMIT 1",
              [crypto.blindIndex(thayDoi.account), userId]);
            if (khac[0]) {
              const [dem] = await connection.query("SELECT COUNT(*) AS n FROM parent_students WHERE parent_user_id = ?", [khac[0].id]);
              trung = { ...khac[0], soHocSinh: toInt(dem[0]?.n) };
            }
          }
          const keHoach = lapKeHoachSua({ hienTai, thayDoi, saiNguoi, trung });
          if (!keHoach.khongDoi) {
            if (keHoach.doiSo) {
              await connection.query(
                "UPDATE users SET account = ?, account_index = ?, login_failures = 0, locked_until = NULL WHERE id = ?",
                [crypto.encrypt(thayDoi.account), crypto.blindIndex(thayDoi.account), userId]);
              // Nhớ số cũ (chỉ mục mù) để lượt nhập file sau không tạo lại tài khoản cho nó;
              // số mới đã có chủ nên bỏ khỏi danh sách (trường hợp đổi qua lại).
              await connection.query("INSERT IGNORE INTO retired_parent_phones (account_index, created_at) VALUES (?, ?)",
                [row.account_index, timestamp]);
              await connection.query("DELETE FROM retired_parent_phones WHERE account_index = ?", [crypto.blindIndex(thayDoi.account)]);
            }
            if (keHoach.doiEmail) {
              await connection.query("UPDATE users SET email = ? WHERE id = ?", [crypto.encrypt(thayDoi.email || null), userId]);
            }
            if (keHoach.doiTen) {
              await connection.query("UPDATE users SET display_name = ? WHERE id = ?", [crypto.encrypt(thayDoi.displayName), userId]);
            }
            if (keHoach.saiNguoi) {
              await connection.query(
                `UPDATE users SET password_salt = NULL, password_hash = NULL, activation_code = NULL,
                  must_change_password = 1, login_failures = 0, locked_until = NULL WHERE id = ?`, [userId]);
              await connection.query("DELETE FROM sessions WHERE user_id = ?", [userId]);
            }
            await insertAudit(connection, {
              actorUserId, action: "UPDATE_PARENT_CONTACT", entityType: "user", entityId: userId,
              before: keHoach.nhatKy.before, after: keHoach.nhatKy.after,
              reason: "Sửa liên hệ phụ huynh ở màn Thông tin học sinh", createdAt: timestamp,
            });
          }
          const { nhatKy, ...ketQua } = keHoach;
          return ketQua;
        });
      } catch (error) {
        // Hai người cùng đổi hai tài khoản sang một số trong cùng một khoảnh khắc: lần
        // kiểm tra ở trên đều thấy trống, ràng buộc UNIQUE chặn lượt ghi thứ hai.
        if (error?.code === "ER_DUP_ENTRY") {
          throw createHttpError(409, "SDT_DA_CO_TAI_KHOAN", "Số này vừa được dùng cho một tài khoản khác. Tải lại rồi thử lại.");
        }
        throw error;
      }
    },

    async themPhuHuynhChoHocSinh({ studentId, account, relationship, email, displayName, ganVaoTaiKhoanCo = false, userIdMoi, actorUserId, timestamp }) {
      try {
        return await withTransaction(async (connection) => {
          const [hocSinh] = await connection.query("SELECT id FROM students WHERE id = ? FOR UPDATE", [studentId]);
          const [coSan] = await connection.query(
            "SELECT id, role, display_name FROM users WHERE account_index = ? LIMIT 1 FOR UPDATE", [crypto.blindIndex(account)]);
          let taiKhoan = null;
          let daLienKet = false;
          if (coSan[0]) {
            const [cacEm] = await connection.query(
              `SELECT s.id, s.name, s.homeroom FROM students s JOIN parent_students ps ON ps.student_id = s.id
               WHERE ps.parent_user_id = ?`, [coSan[0].id]);
            taiKhoan = {
              id: coSan[0].id, role: coSan[0].role, displayName: crypto.decrypt(coSan[0].display_name),
              hocSinh: cacEm.map((em) => ({ name: crypto.decrypt(em.name), homeroom: em.homeroom })),
            };
            daLienKet = cacEm.some((em) => em.id === studentId);
          }
          const keHoach = lapKeHoachThem({ coHocSinh: hocSinh.length > 0, taiKhoan, daLienKet, ganVaoTaiKhoanCo });
          const parentUserId = keHoach.taoTaiKhoan ? userIdMoi : taiKhoan.id;
          if (keHoach.taoTaiKhoan) {
            // Y như tài khoản tạo lúc nhập danh bạ: chưa có mật khẩu riêng, mật khẩu khởi
            // tạo là chính số điện thoại, bắt buộc đổi ngay lần đầu.
            await connection.query(
              `INSERT INTO users (id, account, account_index, display_name, email, role, password_salt, password_hash,
                activation_code, auth_provider, must_change_password, login_failures, locked_until, active, created_at)
               VALUES (?, ?, ?, ?, ?, 'parent', NULL, NULL, NULL, 'local', 1, 0, NULL, 1, ?)`,
              [parentUserId, crypto.encrypt(account), crypto.blindIndex(account), crypto.encrypt(displayName),
                crypto.encrypt(email || null), timestamp]);
          }
          // Quản trị chủ động thêm lại chính số này: số đã có chủ, bỏ khỏi danh sách số đã đổi.
          await connection.query("DELETE FROM retired_parent_phones WHERE account_index = ?", [crypto.blindIndex(account)]);
          await connection.query(
            "INSERT INTO parent_students (parent_user_id, student_id, relationship) VALUES (?, ?, ?)",
            [parentUserId, studentId, relationship]);
          await insertAudit(connection, {
            actorUserId, action: "ADD_PARENT_CONTACT", entityType: "student", entityId: studentId,
            after: { parentUserId, account: cheSdt(account), relationship, taoTaiKhoan: keHoach.taoTaiKhoan },
            reason: "Thêm SĐT phụ huynh ở màn Thông tin học sinh", createdAt: timestamp,
          });
          return { parentUserId, taoTaiKhoan: keHoach.taoTaiKhoan };
        });
      } catch (error) {
        if (error?.code === "ER_DUP_ENTRY") {
          throw createHttpError(409, "DA_LIEN_KET", "Số này vừa được thêm cho em hoặc vừa được tạo tài khoản. Tải lại rồi thử lại.");
        }
        throw error;
      }
    },

    /* ---------- Danh mục ---------- */

    async listClubs() {
      const rows = await query(`${CATALOG_SELECT}
        WHERE c.active = 1 AND cc.active = 1
        ORDER BY c.sort_order, c.category, c.name, cc.sort_order, cc.day_of_week, cc.start_time`);
      return rows.map(normalizeCatalogRow);
    },

    // Trả HAI con số cho mỗi lớp: chỗ ĐÃ CÓ CHỦ (đã đóng phí trở đi) và số đơn ĐANG
    // CHỜ ĐÓNG PHÍ. Con số thứ hai không đổi sĩ số, nhưng thiếu nó thì màn hình nói
    // thật một nửa — xem chú thích ở clubRows trong server.mjs.
    async getEnrollmentCounts() {
      const rows = await query(`SELECT cc.id, cc.enrolled_base + COALESCE(SUM(
        CASE WHEN r.status IN (${SEAT_HOLDING_SQL}) THEN 1 ELSE 0 END), 0) AS enrolled,
        COALESCE(SUM(CASE WHEN r.status IN (${PENDING_SEAT_SQL}) THEN 1 ELSE 0 END), 0) AS pending
        FROM club_classes cc LEFT JOIN registrations r ON r.class_id = cc.id
        GROUP BY cc.id, cc.enrolled_base`);
      return Object.fromEntries(rows.map((row) => [row.id, { enrolled: toInt(row.enrolled), pending: toInt(row.pending) }]));
    },

    async listPeriods() {
      const rows = await query(`SELECT id, name, school_year AS schoolYear, term, open_at AS openAt,
        close_at AS closeAt, status, max_clubs_per_student AS maxClubsPerStudent, note, updated_at AS updatedAt
        FROM registration_periods ORDER BY open_at DESC`);
      return rows.map((row) => ({ ...row, maxClubsPerStudent: toInt(row.maxClubsPerStudent) || 3, note: row.note || "" }));
    },

    async savePeriod(periodId, data) {
      await query(
        `INSERT INTO registration_periods (id, name, school_year, term, open_at, close_at, status,
          max_clubs_per_student, note, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE name = VALUES(name), school_year = VALUES(school_year), term = VALUES(term),
          open_at = VALUES(open_at), close_at = VALUES(close_at), status = VALUES(status),
          max_clubs_per_student = VALUES(max_clubs_per_student), note = VALUES(note), updated_at = VALUES(updated_at)`,
        [periodId, data.name, data.schoolYear, data.term, data.openAt, data.closeAt, data.status,
          toInt(data.maxClubsPerStudent) || 3, data.note || "", data.updatedAt || null],
      );
      return { id: periodId, ...data };
    },

    async adminCatalog() {
      const [clubRows, classRows, countRows] = await Promise.all([
        query("SELECT id, code, name, category, description, emoji, visual, grades, sort_order, active FROM clubs ORDER BY sort_order, category, name"),
        query(`SELECT id, club_id, period_id, name, code, day_of_week, start_time, end_time, schedule_label, grades, room, teacher_phone,
          teacher, capacity, min_capacity, enrolled_base, fee, hoc_lieu, so_buoi, dang_tuyen, nguong_sap_du,
          waitlist_enabled, sort_order, active
          FROM club_classes ORDER BY sort_order, day_of_week, start_time`),
        query(`SELECT class_id,
            SUM(CASE WHEN status IN (${SEAT_HOLDING_SQL}) THEN 1 ELSE 0 END) AS active_count,
            SUM(CASE WHEN status IN (${PENDING_SEAT_SQL}) THEN 1 ELSE 0 END) AS pending_count
          FROM registrations GROUP BY class_id`),
      ]);
      const activeRegistrations = Object.fromEntries(countRows.map((row) => [row.class_id, toInt(row.active_count)]));
      const pendingRegistrations = Object.fromEntries(countRows.map((row) => [row.class_id, toInt(row.pending_count)]));
      const enrolled = Object.fromEntries(classRows.map((row) => [row.id, toInt(row.enrolled_base) + (activeRegistrations[row.id] || 0)]));
      return {
        clubs: clubRows.map((row) => ({
          id: row.id, code: row.code, name: row.name, category: row.category, description: row.description || "",
          emoji: row.emoji || "🎯", visual: row.visual, grades: jsonArray(row.grades),
          sortOrder: toInt(row.sort_order), active: toBool(row.active),
        })),
        classes: classRows.map((row) => ({
          id: row.id, clubId: row.club_id, periodId: row.period_id, name: row.name || "", code: row.code || "",
          teacherPhone: row.teacher_phone || "",
          dayOfWeek: toInt(row.day_of_week), startTime: row.start_time, endTime: row.end_time,
          scheduleLabel: row.schedule_label, grades: jsonArray(row.grades), room: row.room, teacher: row.teacher,
          capacity: toInt(row.capacity), minCapacity: toInt(row.min_capacity), enrolledBase: toInt(row.enrolled_base),
          fee: toInt(row.fee), hocLieu: toInt(row.hoc_lieu), soBuoi: toInt(row.so_buoi), dangTuyen: toBool(row.dang_tuyen),
          nguongSapDu: toInt(row.nguong_sap_du), waitlistEnabled: toBool(row.waitlist_enabled), sortOrder: toInt(row.sort_order),
          active: toBool(row.active),
        })),
        enrolled,
        activeRegistrations,
        pendingRegistrations,
      };
    },

    async saveClub(clubId, data, connection = null) {
      await (connection || pool).query(
        `INSERT INTO clubs (id, code, name, category, description, emoji, visual, grades, sort_order, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE code = VALUES(code), name = VALUES(name), category = VALUES(category),
          description = VALUES(description), emoji = VALUES(emoji), visual = VALUES(visual),
          grades = VALUES(grades), sort_order = VALUES(sort_order), active = VALUES(active)`,
        [clubId, data.code, data.name, data.category, data.description || "", data.emoji || "🎯", data.visual,
          JSON.stringify(data.grades || []), toInt(data.sortOrder), data.active === false ? 0 : 1],
      );
      return { id: clubId, ...data };
    },

    async listKhaoSat() {
      const rows = await query(`SELECT id, class_id, period_id, period_sau, class_id_sau, si_so_toi_thieu,
        si_so_toi_da, mo_luc, dong_luc, trang_thai, ket_cuc, quyet_dinh_luc, ghi_chu, created_at, updated_at
        FROM khao_sat ORDER BY created_at DESC`);
      return rows.map((row) => ({
        id: row.id, classId: row.class_id, periodId: row.period_id, periodSau: row.period_sau || null,
        classIdSau: row.class_id_sau || null, siSoToiThieu: toInt(row.si_so_toi_thieu),
        siSoToiDa: toInt(row.si_so_toi_da), moLuc: row.mo_luc || null, dongLuc: row.dong_luc || null,
        trangThai: row.trang_thai, ketCuc: row.ket_cuc, quyetDinhLuc: row.quyet_dinh_luc || null,
        ghiChu: row.ghi_chu || "", createdAt: row.created_at, updatedAt: row.updated_at,
      }));
    },

    async listKhaoSatTraLoi() {
      const rows = await query(`SELECT id, khao_sat_id, student_id, registration_id, parent_user_id,
        tra_loi, ghi_chu, luc FROM khao_sat_tra_loi`);
      return rows.map((row) => ({
        id: row.id, khaoSatId: row.khao_sat_id, studentId: row.student_id,
        registrationId: row.registration_id || null, parentUserId: row.parent_user_id || null,
        traLoi: row.tra_loi, ghiChu: row.ghi_chu || "", luc: row.luc,
      }));
    },

    async luuKhaoSat(ban) {
      await query(`INSERT INTO khao_sat (id, class_id, period_id, period_sau, class_id_sau,
        si_so_toi_thieu, si_so_toi_da, mo_luc, dong_luc, trang_thai, ket_cuc, quyet_dinh_luc,
        ghi_chu, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE period_sau = VALUES(period_sau), class_id_sau = VALUES(class_id_sau),
          si_so_toi_thieu = VALUES(si_so_toi_thieu), si_so_toi_da = VALUES(si_so_toi_da),
          mo_luc = VALUES(mo_luc), dong_luc = VALUES(dong_luc), trang_thai = VALUES(trang_thai),
          ket_cuc = VALUES(ket_cuc), quyet_dinh_luc = VALUES(quyet_dinh_luc),
          ghi_chu = VALUES(ghi_chu), updated_at = VALUES(updated_at)`,
        [ban.id, ban.classId, ban.periodId, ban.periodSau, ban.classIdSau, toInt(ban.siSoToiThieu),
          toInt(ban.siSoToiDa), ban.moLuc, ban.dongLuc, ban.trangThai, ban.ketCuc, ban.quyetDinhLuc,
          ban.ghiChu, ban.createdAt, ban.updatedAt]);
      return ban;
    },

    /** Upsert theo (khao_sat_id, student_id): bấm hai lần không thành hai dòng. */
    async ghiTraLoiKhaoSat(ban) {
      await query(`INSERT INTO khao_sat_tra_loi (id, khao_sat_id, student_id, registration_id,
        parent_user_id, tra_loi, ghi_chu, luc) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE registration_id = VALUES(registration_id),
          parent_user_id = VALUES(parent_user_id), tra_loi = VALUES(tra_loi),
          ghi_chu = VALUES(ghi_chu), luc = VALUES(luc)`,
        [ban.id, ban.khaoSatId, ban.studentId, ban.registrationId, ban.parentUserId,
          ban.traLoi, ban.ghiChu, ban.luc]);
      return ban;
    },

    async listClubCategories() {
      const rows = await query(`SELECT id, name, name_key AS nameKey, emoji, sort_order AS sortOrder, active, updated_at AS updatedAt
        FROM club_categories ORDER BY sort_order, name`);
      return rows.map((row) => ({
        id: row.id, name: row.name, nameKey: row.nameKey, emoji: row.emoji || "",
        sortOrder: toInt(row.sortOrder), active: toBool(row.active), updatedAt: row.updatedAt,
      }));
    },

    /**
     * Ghi một nhóm môn, và trong CÙNG giao dịch đẩy tên mới xuống các CLB đang dùng.
     *
     * Vì sao một giao dịch: đổi tên nhóm rồi mới sửa clubs ở lượt ghi thứ hai, lỡ
     * đứt giữa chừng là nửa số CLB mang tên mới nửa mang tên cũ — đúng hiện tượng
     * cổng phụ huynh mọc ra hai nút lọc gần giống nhau.
     *
     * Và vì sao cập nhật theo clubIds chứ không phải WHERE category = tên cũ: mọi
     * bảng ở đây COLLATE utf8mb4_unicode_ci nên `= 'Thể thao'` trên MySQL ăn luôn
     * 'THE THAO', 'Thế thao', còn SQLite của bộ kiểm thử thì so từng byte. Cùng một
     * câu lệnh cho hai kết quả khác nhau là loại lỗi chỉ lộ ra trên máy chủ thật.
     */
    async luuNhomMon({ id, name, nameKey, emoji = "", sortOrder = 0, active = true, clubIds = [], xoaId = null, updatedAt }) {
      return withTransaction(async (connection) => {
        await connection.query(
          `INSERT INTO club_categories (id, name, name_key, emoji, sort_order, active, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE name = VALUES(name), name_key = VALUES(name_key), emoji = VALUES(emoji),
            sort_order = VALUES(sort_order), active = VALUES(active), updated_at = VALUES(updated_at)`,
          [id, name, nameKey, emoji, toInt(sortOrder), active === false ? 0 : 1, updatedAt],
        );
        // Gộp: bỏ dòng nhóm nguồn SAU khi đã chuyển hết CLB sang tên đích.
        if (xoaId && xoaId !== id) await connection.query("DELETE FROM club_categories WHERE id = ?", [xoaId]);
        if (clubIds.length) {
          // affectedRows ở đây là số dòng KHỚP chứ không phải số dòng ĐỔI, nhờ cờ
          // FOUND_ROWS mà mysql2 bật sẵn. Bỏ cờ đó đi thì CLB đã mang đúng chữ mới sẽ
          // không được tính, và phép kiểm dưới sẽ báo lệch oan.
          const [ketQua] = await connection.query("UPDATE clubs SET category = ? WHERE id IN (?)", [name, clubIds]);
          // Số dòng đổi ít hơn số đã hứa với người dùng nghĩa là có CLB vừa bị xoá
          // hoặc đổi nhóm ở một phiên khác. Dừng hẳn còn hơn báo "đã đổi 8 CLB" khi
          // mới đổi 6.
          if (toInt(ketQua.affectedRows) !== clubIds.length) {
            throw createHttpError(409, "NHOM_DOI_TEN_LECH",
              `Chỉ cập nhật được ${toInt(ketQua.affectedRows)}/${clubIds.length} CLB — danh mục vừa bị sửa ở nơi khác. Hãy tải lại trang rồi làm lại.`);
          }
        }
        return { id, name, nameKey, emoji, sortOrder: toInt(sortOrder), active: active !== false, updatedAt };
      });
    },

    async xoaNhomMon(id) {
      await query("DELETE FROM club_categories WHERE id = ?", [id]);
    },

    /**
     * Xoá hẳn một CLB. Chỉ gọi sau khi tầng nghiệp vụ đã xác nhận CLB không còn ca
     * học nào — kể cả ca đã ẩn. Khoá ngoại fk_club_classes_club không khai ON DELETE
     * nên MySQL vẫn chặn nếu còn sót, đây là lớp chặn thứ hai chứ không phải lớp đầu.
     */
    async xoaClb(clubId) {
      await query("DELETE FROM clubs WHERE id = ?", [clubId]);
    },

    async saveClass(classId, data, connection = null) {
      await (connection || pool).query(
        `INSERT INTO club_classes (id, club_id, period_id, name, code, day_of_week, start_time, end_time, schedule_label,
          grades, room, teacher, teacher_phone, capacity, min_capacity, enrolled_base, fee, hoc_lieu, so_buoi, dang_tuyen, nguong_sap_du,
          waitlist_enabled, sort_order, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE club_id = VALUES(club_id), period_id = VALUES(period_id), name = VALUES(name), code = VALUES(code),
          day_of_week = VALUES(day_of_week), start_time = VALUES(start_time), end_time = VALUES(end_time),
          schedule_label = VALUES(schedule_label), grades = VALUES(grades), room = VALUES(room),
          teacher = VALUES(teacher), teacher_phone = VALUES(teacher_phone), capacity = VALUES(capacity), min_capacity = VALUES(min_capacity),
          enrolled_base = VALUES(enrolled_base), fee = VALUES(fee), hoc_lieu = VALUES(hoc_lieu), so_buoi = VALUES(so_buoi),
          dang_tuyen = VALUES(dang_tuyen), nguong_sap_du = VALUES(nguong_sap_du), waitlist_enabled = VALUES(waitlist_enabled),
          sort_order = VALUES(sort_order), active = VALUES(active)`,
        [classId, data.clubId, data.periodId, data.name || "", data.code || "", data.dayOfWeek, data.startTime, data.endTime,
          data.scheduleLabel, JSON.stringify(data.grades || []), data.room, data.teacher, data.teacherPhone || "", toInt(data.capacity),
          toInt(data.minCapacity), toInt(data.enrolledBase), toInt(data.fee), toInt(data.hocLieu), toInt(data.soBuoi),
          data.dangTuyen === false ? 0 : 1, data.nguongSapDu === undefined ? 3 : toInt(data.nguongSapDu),
          data.waitlistEnabled === false ? 0 : 1, toInt(data.sortOrder), data.active === false ? 0 : 1],
      );
      return { id: classId, ...data };
    },

    async bulkSaveCatalog({ clubs: clubWrites = [], classes: classWrites = [] }) {
      await withTransaction(async (connection) => {
        for (const item of clubWrites) await this.saveClub(item.id, item.data, connection);
        for (const item of classWrites) await this.saveClass(item.id, item.data, connection);
      });
    },

    async appendAudit(entry) {
      await insertAudit(null, entry);
    },

    /* ---------- Đăng ký ---------- */

    async listRegistrations({ parentUserId, status, studentId } = {}) {
      const conditions = ["1 = 1"];
      const params = [];
      if (parentUserId) { conditions.push("r.parent_user_id = ?"); params.push(parentUserId); }
      if (status && status !== "all") { conditions.push("r.status = ?"); params.push(status); }
      if (studentId) { conditions.push("r.student_id = ?"); params.push(studentId); }
      const rows = await query(
        `SELECT r.id, r.group_id AS groupId, r.student_id AS studentId, r.parent_user_id AS parentUserId,
          r.class_id AS classId, r.period_id AS periodId, r.status, r.fee_snapshot AS feeSnapshot, r.fee_paid AS feePaid,
          r.schedule_snapshot AS scheduleSnapshot, r.terms_accepted_at AS termsAcceptedAt,
          r.created_at AS createdAt, r.updated_at AS updatedAt,
          cc.club_id AS clubId, cc.day_of_week AS dayOfWeek, cc.start_time AS startTime, cc.end_time AS endTime
         FROM registrations r JOIN club_classes cc ON cc.id = r.class_id
         WHERE ${conditions.join(" AND ")} ORDER BY r.created_at DESC`,
        params,
      );
      return rows.map((row) => ({ ...row, feeSnapshot: toInt(row.feeSnapshot), dayOfWeek: toInt(row.dayOfWeek) }));
    },

    async hydrateRegistrations(rows) {
      if (!rows.length) return [];
      const studentIds = [...new Set(rows.map((row) => row.studentId).filter(Boolean))];
      const classIds = [...new Set(rows.map((row) => row.classId).filter(Boolean))];
      const [studentRows, classes] = await Promise.all([
        studentIds.length ? query("SELECT id, name, homeroom, code, date_of_birth FROM students WHERE id IN (?)", [studentIds]) : [],
        classIds.length
          ? query(`SELECT cc.id, cc.room, cc.teacher, cc.name AS className, cc.club_id AS clubId, c.name AS clubName
              FROM club_classes cc JOIN clubs c ON c.id = cc.club_id WHERE cc.id IN (?)`, [classIds])
          : [],
      ]);
      const students = studentRows.map((row) => ({
        ...row,
        name: crypto.decrypt(row.name),
        code: crypto.decrypt(row.code),
        dateOfBirth: crypto.decrypt(row.date_of_birth) || null,
      }));
      const studentMap = new Map(students.map((row) => [row.id, row]));
      const classMap = new Map(classes.map((row) => [row.id, row]));
      return rows.map((registration) => {
        const clubClass = classMap.get(registration.classId) || {};
        return {
          registration,
          student: studentMap.get(registration.studentId) || {},
          clubClass,
          club: clubClass.clubId ? { id: clubClass.clubId, name: clubClass.clubName } : {},
        };
      });
    },

    async createRegistrations(args) {
      return withTransaction((connection) => taoDonTrongGiaoDich(connection, args));
    },

    /**
     * Phụ huynh đổi một đơn CHƯA đóng phí sang lớp khác, trong MỘT giao dịch: khoá đơn
     * cũ, kiểm lại nó vẫn chưa đóng phí (có thể vừa được giáo vụ xác nhận phí), chuyển
     * nó sang "Đã đổi lớp", rồi tạo đơn mới bằng đúng đường tạo đơn thường — khoá lớp,
     * kiểm trùng lớp, trùng giờ, dừng tuyển, sĩ số. Đơn cũ đã đổi trạng thái trong cùng
     * giao dịch nên không còn tính là vướng giờ với lớp thay nó.
     */
    async doiLopPhuHuynh({ donCuId, ...taoMoi }) {
      return withTransaction(async (connection) => {
        const [cu] = await connection.query(
          "SELECT id, student_id, status, fee_paid, class_id FROM registrations WHERE id = ? FOR UPDATE", [donCuId]);
        const don = cu[0];
        if (!don || don.student_id !== taoMoi.studentId) {
          throw createHttpError(404, "REGISTRATION_NOT_FOUND", "Không tìm thấy đơn đăng ký cần đổi.");
        }
        if (don.class_id === taoMoi.clubs?.[0]?.id) {
          throw createHttpError(422, "DOI_LOP_CUNG_LOP", "Lớp mới trùng với lớp đang đăng ký.");
        }
        if (!DOI_LOP_DUOC.includes(don.status) || toInt(don.fee_paid) === 1) {
          throw createHttpError(409, "DOI_LOP_DA_DONG_PHI",
            "Lớp cũ đã đóng phí hoặc đã được xếp nên không tự đổi được. Vui lòng liên hệ nhà trường để chuyển lớp.");
        }
        await connection.query("UPDATE registrations SET status = ?, updated_at = ? WHERE id = ?",
          [STATUS.daDoiLop, taoMoi.timestamp, donCuId]);
        await insertAudit(connection, {
          actorUserId: taoMoi.actorUserId, action: "PARENT_SWITCH_CLASS", entityType: "registration", entityId: donCuId,
          before: { status: don.status, classId: don.class_id }, after: { status: STATUS.daDoiLop }, createdAt: taoMoi.timestamp,
        });
        return taoDonTrongGiaoDich(connection, taoMoi);
      });
    },

    /**
     * Ghi một lần nhập đăng ký hàng loạt — bản chạy thật của nhà trường.
     *
     * Tạo đơn và hạ enrolled_base nằm trong CÙNG một giao dịch, không tách được:
     * các em này đang được đếm trong enrolled_base ("ghi danh sẵn ngoài hệ thống"),
     * nhập mà không hạ là sĩ số phồng lên gấp đôi; hạ trước rồi mới nhập là mở
     * toang hàng chục chỗ trống thật cho 4.445 học sinh trong khoảng giữa hai bước.
     *
     * KHÔNG chặn theo sĩ số. Các em này đã đóng phí và đang ngồi trong phòng học
     * thật rồi — chặn ở đây là bắt hệ thống nói khác sự thật. Màn xem trước đã nói
     * trước sĩ số sẽ thành bao nhiêu để người vận hành quyết trước khi bấm.
     */
    /**
     * Nhà trường thêm học sinh vào MỘT lớp từ màn Danh sách lớp CLB.
     *
     * Tạo đơn và hạ "ghi danh sẵn" trong CÙNG một giao dịch, vì cùng một lý do như
     * đường nhập hàng loạt: các em đó đang được đếm trong enrolled_base, tạo đơn mà
     * không hạ là sĩ số phồng gấp đôi, còn hạ trước rồi mới tạo là mở toang chỗ trống
     * thật trong khoảng giữa hai bước. Khoá dòng lớp trước, để không giành chỗ với
     * phụ huynh đang đăng ký.
     */
    async themHocSinhVaoLop({
      actorUserId, groupId, timestamp, classId, periodId, trangThai, daThuPhi,
      feeSnapshot, scheduleSnapshot, rows, enrolledBaseMoi, haGhiDanhSan,
    }) {
      return withTransaction(async (connection) => {
        const [lop] = await connection.query(
          "SELECT id, enrolled_base FROM club_classes WHERE id = ? FOR UPDATE", [classId]);
        if (!lop.length) throw createHttpError(404, "CLASS_NOT_FOUND", "Không tìm thấy lớp.");

        const maConTrong = async (ma) => {
          let thu = ma;
          for (let lan = 0; lan < 8; lan += 1) {
            const [co] = await connection.query("SELECT 1 FROM registrations WHERE id = ? LIMIT 1", [thu]);
            if (!co.length) return thu;
            thu = `${thu}${lan}`;
          }
          throw createHttpError(500, "REGISTRATION_ID_EXHAUSTED", "Không sinh được mã đơn mới. Vui lòng thử lại.");
        };

        let daTao = 0;
        for (const row of rows) {
          const registrationId = await maConTrong(row.maDon);
          await connection.query(
            `INSERT INTO registrations (id, group_id, student_id, parent_user_id, class_id, period_id, status,
              fee_snapshot, fee_paid, schedule_snapshot, terms_accepted_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [registrationId, groupId, row.studentId, row.parentUserId || null, classId, periodId || null,
              trangThai, toInt(feeSnapshot), daThuPhi ? 1 : 0, scheduleSnapshot || "", timestamp, timestamp, timestamp],
          );
          await insertAudit(connection, {
            actorUserId, action: "ADD_STUDENT_TO_CLASS", entityType: "registration", entityId: registrationId,
            after: { status: trangThai, feePaid: daThuPhi, classId, studentId: row.studentId, groupId },
            reason: "Nhà trường thêm học sinh vào lớp từ màn Danh sách lớp CLB.", createdAt: timestamp,
          });
          daTao += 1;
        }

        let daHaBase = 0;
        if (haGhiDanhSan) {
          const baseHienTai = toInt(lop[0].enrolled_base);
          const baseMoi = Math.max(0, Math.min(baseHienTai, toInt(enrolledBaseMoi)));
          if (baseMoi !== baseHienTai) {
            await connection.query("UPDATE club_classes SET enrolled_base = ? WHERE id = ?", [baseMoi, classId]);
            await insertAudit(connection, {
              actorUserId, action: "ADJUST_ENROLLED_BASE", entityType: "club_class", entityId: classId,
              before: { enrolledBase: baseHienTai }, after: { enrolledBase: baseMoi },
              reason: `Hạ theo ${baseHienTai - baseMoi} em vừa thêm thành đơn, để không đếm hai lần.`,
              createdAt: timestamp,
            });
            daHaBase = baseHienTai - baseMoi;
          }
        }
        return { daTao, daHaBase };
      });
    },

    async nhapDangKyHangLoat({ actorUserId, groupId, timestamp, trangThai, daThuPhi, haGhiDanhSan, periodId, rows, caAnhHuong }) {
      return withTransaction(async (connection) => {
        const classIds = [...new Set(rows.map((row) => row.classId))];
        if (!classIds.length) return { daTao: 0, daHaBase: 0 };
        // Khoá dòng lớp: một lượt nhập vài trăm đơn chạy song song với phụ huynh
        // đang giành chỗ cuối là chuyện phải tránh.
        const [lop] = await connection.query(
          "SELECT id, fee, hoc_lieu, schedule_label, enrolled_base FROM club_classes WHERE id IN (?) FOR UPDATE", [classIds]);
        const lopById = new Map(lop.map((row) => [row.id, row]));

        const maConTrong = async (ma) => {
          let thu = ma;
          for (let lan = 0; lan < 8; lan += 1) {
            const [co] = await connection.query("SELECT 1 FROM registrations WHERE id = ? LIMIT 1", [thu]);
            if (!co.length) return thu;
            thu = `${thu}${lan}`;
          }
          throw createHttpError(500, "REGISTRATION_ID_EXHAUSTED", "Không sinh được mã đơn mới. Vui lòng thử lại.");
        };

        let daTao = 0;
        for (const row of rows) {
          const ca = lopById.get(row.classId);
          if (!ca) continue;
          const registrationId = await maConTrong(row.maDon);
          await connection.query(
            `INSERT INTO registrations (id, group_id, student_id, parent_user_id, class_id, period_id, status,
              fee_snapshot, fee_paid, schedule_snapshot, terms_accepted_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [registrationId, groupId, row.studentId, row.parentUserId || null, row.classId, periodId, trangThai,
              toInt(ca.fee) + toInt(ca.hoc_lieu), daThuPhi ? 1 : 0, ca.schedule_label || "", timestamp, timestamp, timestamp],
          );
          await insertAudit(connection, {
            actorUserId, action: "IMPORT_REGISTRATION", entityType: "registration", entityId: registrationId,
            after: { status: trangThai, feePaid: daThuPhi, classId: row.classId, studentId: row.studentId, groupId },
            reason: `Nhập hàng loạt từ file đăng ký, dòng ${row.dong}.`, createdAt: timestamp,
          });
          daTao += 1;
        }

        let daHaBase = 0;
        if (haGhiDanhSan) {
          for (const ca of caAnhHuong) {
            const hienTai = toInt(lopById.get(ca.classId)?.enrolled_base);
            if (ca.enrolledBaseDeXuat === hienTai) continue;
            await connection.query("UPDATE club_classes SET enrolled_base = ? WHERE id = ?",
              [ca.enrolledBaseDeXuat, ca.classId]);
            await insertAudit(connection, {
              actorUserId, action: "ADJUST_ENROLLED_BASE", entityType: "club_class", entityId: ca.classId,
              before: { enrolledBase: hienTai }, after: { enrolledBase: ca.enrolledBaseDeXuat },
              reason: `Hạ theo ${ca.soEmNhapVao} em vừa nhập thành đơn, để không đếm hai lần.`, createdAt: timestamp,
            });
            daHaBase += 1;
          }
        }

        return { daTao, daHaBase };
      });
    },

    async createSupportRequest(request) {
      await query(
        `INSERT INTO support_requests (id, parent_user_id, registration_id, topic, message, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [request.id, request.parentUserId, request.registrationId || null, request.topic, request.message,
          request.status || "open", request.createdAt],
      );
    },

    // Chi tiết một đơn cho màn hình quản trị: học sinh, bố/mẹ, và lịch sử thay đổi.
    // Gộp một lượt gọi thay vì ba, và lấy thẳng từ máy chủ chứ không tin vào bản
    // ghi mà trình duyệt đang giữ — bảng ngoài có thể đã cũ vài phút.
    async registrationDetail(registrationId) {
      const registration = await first(
        `SELECT r.id, r.group_id AS groupId, r.student_id AS studentId, r.class_id AS classId, r.status,
           r.fee_snapshot AS feeSnapshot, r.schedule_snapshot AS scheduleSnapshot,
           r.created_at AS createdAt, r.updated_at AS updatedAt, r.fee_paid AS feePaid,
           cc.name AS classLabel, cc.room, cc.teacher, c.name AS clubName
         FROM registrations r
         LEFT JOIN club_classes cc ON cc.id = r.class_id
         LEFT JOIN clubs c ON c.id = cc.club_id
         WHERE r.id = ?`, [registrationId]);
      if (!registration) return null;

      const [studentRow, parentRows, auditRows] = await Promise.all([
        first("SELECT id, code, name, date_of_birth, grade, homeroom, level, status FROM students WHERE id = ?", [registration.studentId]),
        query(`SELECT u.id, u.account, u.display_name, u.email, ps.relationship
               FROM parent_students ps JOIN users u ON u.id = ps.parent_user_id
               WHERE ps.student_id = ?`, [registration.studentId]),
        query(`SELECT a.id, a.action, a.before_json, a.after_json, a.reason, a.created_at, u.display_name AS actor_name
               FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
               WHERE a.entity_type = 'registration' AND a.entity_id = ?
               ORDER BY a.created_at DESC, a.id DESC`, [String(registrationId)]),
      ]);

      return {
        registration,
        student: studentRow ? {
          id: studentRow.id, code: crypto.decrypt(studentRow.code), name: crypto.decrypt(studentRow.name),
          dateOfBirth: crypto.decrypt(studentRow.date_of_birth) || null, grade: toInt(studentRow.grade),
          homeroom: studentRow.homeroom, level: studentRow.level, status: studentRow.status,
        } : null,
        parents: parentRows.map((row) => ({
          id: row.id, name: crypto.decrypt(row.display_name), account: crypto.decrypt(row.account),
          email: crypto.decrypt(row.email) || null, relationship: row.relationship || null,
        })),
        history: auditRows.map((row) => ({
          id: row.id, action: row.action, actorName: row.actor_name ? crypto.decrypt(row.actor_name) : null,
          // before_json/after_json là cột kiểu JSON của MySQL nên driver đã phân
          // giải sẵn thành object; gọi JSON.parse lần nữa là ném SyntaxError. Trên
          // SQLite chúng là TEXT nên bộ kiểm thử không bao giờ chạm phải chỗ này.
          before: jsonOrNull(row.before_json),
          after: jsonOrNull(row.after_json),
          reason: row.reason || null, createdAt: row.created_at,
        })),
      };
    },

    // Đổi trạng thái thủ công. Khóa dòng trước khi đọc để hai giáo vụ bấm cùng lúc
    // không ghi đè nhau, và ghi nhật ký TRONG cùng giao dịch — nếu tách ra thì có
    // lúc trạng thái đã đổi mà lịch sử không có dòng nào.
    async changeRegistrationStatus({ registrationId, status, actorUserId, timestamp, reason = null }) {
      return withTransaction(async (connection) => {
        const [rows] = await connection.query(
          "SELECT id, status, class_id FROM registrations WHERE id = ? FOR UPDATE", [registrationId]);
        const registration = rows[0];
        if (!registration) throw createHttpError(404, "REGISTRATION_NOT_FOUND", "Không tìm thấy đơn đăng ký.");
        if (registration.status === status) return { id: registrationId, status, changed: false };
        if (registration.status === STATUS.daDoiLop) {
          throw createHttpError(409, "DON_DA_DOI_LOP", "Đơn này phụ huynh đã đổi sang lớp khác, không đổi trạng thái được. Hãy xử lý đơn mới.");
        }

        if (holdsSeat(status) && !holdsSeat(registration.status)) {
          const [lopRows] = await connection.query(
            "SELECT capacity, enrolled_base FROM club_classes WHERE id = ? FOR UPDATE", [registration.class_id]);
          const lop = lopRows[0];
          if (lop) {
            const [demRows] = await connection.query(
              `SELECT COUNT(*) AS n FROM registrations WHERE class_id = ? AND status IN (${SEAT_HOLDING_SQL}) AND id <> ?`,
              [registration.class_id, registrationId]);
            if (toInt(lop.enrolled_base) + toInt(demRows[0]?.n) >= toInt(lop.capacity)) {
              throw createHttpError(409, "CLASS_FULL",
                `Lớp đã đủ ${toInt(lop.capacity)} chỗ (tính theo số em đã đóng phí). Không chuyển đơn này sang trạng thái giữ chỗ được.`);
            }
          }
        }
        await connection.query("UPDATE registrations SET status = ?, updated_at = ? WHERE id = ?", [status, timestamp, registrationId]);
        await insertAudit(connection, {
          actorUserId, action: "CHANGE_REGISTRATION_STATUS", entityType: "registration", entityId: registrationId,
          before: { status: registration.status }, after: { status }, reason, createdAt: timestamp,
        });
        return { id: registrationId, status, changed: true };
      });
    },

    /**
     * Xác nhận đã đóng phí. Từ khi chỗ chỉ được giữ lúc đóng phí, ĐÂY mới là thời
     * điểm giành chỗ thật sự — trước đây hàm này không hề đếm sĩ số, nên lớp 12 chỗ
     * chốt được 13 đơn mà không ai cản (đã dựng máy chủ thật và đo).
     *
     * Lớp đã đủ chỗ thì đơn vẫn được ghi nhận ĐÃ THU TIỀN nhưng chuyển sang XẾP
     * CHỜ, theo quyết định của nhà trường: tiền đã cầm rồi thì không chặn cứng
     * người ta được, nhưng cũng không được nhận vượt trần lớp.
     */
    async confirmPayment({ registrationId, actorUserId, timestamp }) {
      return withTransaction(async (connection) => {
        const [rows] = await connection.query(
          "SELECT id, status, class_id FROM registrations WHERE id = ? FOR UPDATE", [registrationId]);
        const registration = rows[0];
        if (!registration) throw createHttpError(404, "REGISTRATION_NOT_FOUND", "Không tìm thấy đơn đăng ký.");
        if (!["payment", "submitted", "waitlist"].includes(registration.status)) {
          throw createHttpError(409, "INVALID_TRANSITION", "Trạng thái hiện tại không cho phép xác nhận phí.");
        }

        // Khoá dòng LỚP trước khi đếm: hai giáo vụ cùng chốt chỗ cuối trong một
        // khoảnh khắc thì người sau phải nhìn thấy chỗ người trước vừa lấy.
        const [lopRows] = await connection.query(
          "SELECT id, capacity, enrolled_base FROM club_classes WHERE id = ? FOR UPDATE", [registration.class_id]);
        const lop = lopRows[0];
        const [demRows] = await connection.query(
          `SELECT COUNT(*) AS n FROM registrations WHERE class_id = ? AND status IN (${SEAT_HOLDING_SQL}) AND id <> ?`,
          [registration.class_id, registrationId]);
        const daDung = toInt(lop?.enrolled_base) + toInt(demRows[0]?.n);
        const conCho = !lop || daDung < toInt(lop.capacity);
        const trangThaiMoi = conCho ? "confirmed" : "waitlist";

        await connection.query(
          "UPDATE registrations SET status = ?, fee_paid = 1, updated_at = ? WHERE id = ?",
          [trangThaiMoi, timestamp, registrationId]);
        await insertAudit(connection, {
          actorUserId, action: "CONFIRM_PAYMENT", entityType: "registration", entityId: registrationId,
          before: { status: registration.status },
          after: { status: trangThaiMoi, feePaid: true },
          reason: conCho ? null : `Lớp đã đủ ${toInt(lop.capacity)} chỗ nên đơn đã đóng phí được chuyển sang xếp chờ.`,
          createdAt: timestamp,
        });
        return { id: registrationId, status: trangThaiMoi, feePaid: true, lopDaDay: !conCho };
      });
    },

    /* ---------- Đồng bộ danh bạ và xuất dữ liệu ---------- */

    async syncDirectory({ snapshot, actorUserId, timestamp, idFactory, source, analysis, allSourcesLoaded, capNhatHocSinhDaCo = false }) {
      const [studentRows, userRows, links, retiredRows] = await Promise.all([
        query("SELECT id, code, name, date_of_birth, grade, homeroom, level, status FROM students"),
        query("SELECT id, account, role, active, email FROM users"),
        query("SELECT parent_user_id AS parentUserId, student_id AS studentId, relationship FROM parent_students"),
        query("SELECT account_index FROM retired_parent_phones"),
      ]);
      const chiMucDaDoi = new Set(retiredRows.map((row) => row.account_index));
      // So sánh phải làm trên bản rõ, nếu không thì mỗi lần mã hóa ra chuỗi khác nhau
      // sẽ khiến mọi bản ghi đều bị coi là đã thay đổi và lần đồng bộ nào cũng ghi lại tất cả.
      const plan = planDirectoryWrites({
        snapshot,
        students: studentRows.map((row) => ({
          id: row.id, code: crypto.decrypt(row.code), name: crypto.decrypt(row.name),
          dateOfBirth: crypto.decrypt(row.date_of_birth), grade: toInt(row.grade),
          homeroom: row.homeroom, level: row.level, status: row.status,
        })),
        users: userRows.map((row) => {
          const account = crypto.decrypt(row.account);
          return {
            id: row.id, account, accountLower: String(account || "").toLowerCase(),
            role: row.role, active: toBool(row.active), email: crypto.decrypt(row.email) || null,
          };
        }),
        links,
        timestamp,
        idFactory,
        allSourcesLoaded,
        capNhatHocSinhDaCo,
        laSoDaDoi: (account) => chiMucDaDoi.has(crypto.blindIndex(account)),
      });

      await withTransaction(async (connection) => {
        for (const write of plan.writes) {
          if (write.collection === "students") {
            await connection.query(
              `INSERT INTO students (id, code, code_index, name, date_of_birth, grade, homeroom, level, status)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE code = VALUES(code), code_index = VALUES(code_index), name = VALUES(name),
                date_of_birth = VALUES(date_of_birth), grade = VALUES(grade), homeroom = VALUES(homeroom),
                level = VALUES(level), status = VALUES(status)`,
              [write.id, crypto.encrypt(write.data.code), crypto.blindIndex(write.data.code),
                crypto.encrypt(write.data.name), crypto.encrypt(write.data.dateOfBirth),
                write.data.grade, write.data.homeroom, write.data.level, write.data.status],
            );
          } else if (write.collection === "users") {
            const data = write.data;
            if (data.account) {
              await connection.query(
                `INSERT INTO users (id, account, account_index, display_name, email, role, password_salt, password_hash,
                  activation_code, auth_provider, must_change_password, login_failures, locked_until, active, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 1, ?)
                 ON DUPLICATE KEY UPDATE active = 1`,
                [write.id, crypto.encrypt(data.account), crypto.blindIndex(data.account),
                  crypto.encrypt(data.displayName), crypto.encrypt(data.email || null), data.role,
                  data.passwordSalt || null, data.passwordHash || null, crypto.encrypt(data.activationCode || null),
                  data.authProvider || "local", data.mustChangePassword ? 1 : 0, data.createdAt],
              );
            } else if (data.email) {
              await connection.query("UPDATE users SET active = 1, email = ? WHERE id = ?",
                [crypto.encrypt(data.email), write.id]);
            } else {
              await connection.query("UPDATE users SET active = 1 WHERE id = ?", [write.id]);
            }
          } else if (write.collection === "parentStudents") {
            await connection.query(
              `INSERT INTO parent_students (parent_user_id, student_id, relationship) VALUES (?, ?, ?)
               ON DUPLICATE KEY UPDATE relationship = VALUES(relationship)`,
              [write.data.parentUserId, write.data.studentId, write.data.relationship],
            );
          }
        }
        const syncId = idFactory("sync");
        await insertAudit(connection, {
          actorUserId, action: "SYNC_STUDENT_DIRECTORY", entityType: "google_sheet", entityId: syncId,
          after: { source, counters: plan.counters, scannedRows: analysis.scannedRows },
          createdAt: timestamp,
        });
        plan.syncId = syncId;
      });

      return { syncId: plan.syncId, counters: plan.counters, scannedRows: analysis.scannedRows, deactivated: plan.deactivated, daCo: plan.daCo, emMatSoDaDoi: plan.emMatSoDaDoi };
    },

    async exportCollection(name, { after = null, limit = 500 } = {}) {
      const definition = EXPORT_QUERIES[name];
      if (!definition) return { rows: [], nextAfter: null };
      const rows = (await query(definition.sql)).map((row) => definition.map(row, crypto))
        .sort((left, right) => String(left.id).localeCompare(String(right.id)));
      const start = after ? rows.findIndex((row) => String(row.id) > String(after)) : 0;
      const page = start < 0 ? [] : rows.slice(start, start + limit);
      return { rows: page, nextAfter: page.length === limit ? page[page.length - 1].id : null };
    },
  };
}
