// Bộ kiểm thử chạy trên SQLite, còn production chạy MySQL. Mọi khác biệt giữa hai
// nền đều là điểm mù — và đã có một lỗi lọt ra tận người dùng đúng kiểu đó:
//
//   Cột before_json/after_json trong MySQL khai kiểu JSON, nên driver mysql2 TRẢ VỀ
//   OBJECT ĐÃ PHÂN GIẢI SẴN. Gọi JSON.parse lần nữa là ném SyntaxError. Trên SQLite
//   hai cột đó là TEXT nên JSON.parse chạy đúng, test xanh, còn nhà trường bấm "Chi
//   tiết" thì nhận "Hệ thống gặp lỗi không mong muốn."
//
// Tệp này canh đúng lớp lỗi đó: những chỗ mà mã nguồn ngầm giả định kiểu dữ liệu
// của một nền, và những chỗ hai kho dữ liệu lệch giao diện với nhau.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const mysql = await readFile(new URL("../mysql-store.mjs", import.meta.url), "utf8");
const firestore = await readFile(new URL("../firestore-store.mjs", import.meta.url), "utf8");

const tenPhuongThuc = (nguon) =>
  new Set([...nguon.matchAll(/^\s{4,6}async ([a-zA-Z][\w]*)\(/gm)].map((m) => m[1]));

test("không JSON.parse thẳng vào cột kiểu JSON của MySQL", () => {
  // MySQL trả object, SQLite trả chuỗi. Phải đi qua jsonOrNull/jsonArray để nhận
  // được cả hai, nếu không thì hỏng đúng ở nền đang chạy thật.
  const pham = [...mysql.matchAll(/JSON\.parse\(\s*(?:row|entry|item)\.\w*_?json/gi)].map((m) => m[0]);
  assert.deepEqual(pham, [], `đọc cột JSON phải qua jsonOrNull: ${pham.join(", ")}`);
});

test("jsonOrNull nhận được cả chuỗi lẫn object đã phân giải", () => {
  // Dựng lại đúng hai hình dạng mà hai nền trả về.
  const khop = mysql.match(/const jsonOrNull = [^\n]+/);
  assert.ok(khop, "thiếu hàm jsonOrNull");
  const jsonOrNull = new Function(`${khop[0]}\nreturn jsonOrNull;`)();

  assert.deepEqual(jsonOrNull('{"status":"payment"}'), { status: "payment" }, "dạng SQLite: chuỗi");
  assert.deepEqual(jsonOrNull({ status: "payment" }), { status: "payment" }, "dạng MySQL: object sẵn");
  assert.equal(jsonOrNull(null), null);
  assert.equal(jsonOrNull(undefined), null);
});

// Khoản nợ CÓ SẴN, không phải mới sinh: Firestore là nền kế thừa và chưa bao giờ
// được nối cổng nhân sự nhà trường (đăng nhập Microsoft, quản lý tài khoản). Ghi ra
// đây để nó không âm thầm phình thêm — thêm phương thức mới cho MySQL mà quên
// Firestore thì bài kiểm dưới đỏ ngay.
const THIEU_O_FIRESTORE_DA_BIET = [
  "close", "findSchoolUserForLogin", "linkMicrosoftLogin", "createSchoolUser",
  "listSchoolUsers", "getUserById", "setSchoolUserDisplayName", "setSchoolUserRole",
  "setSchoolUserActive", "setSchoolUserAccount",
  // Nhập đăng ký hàng loạt từ file Google Form: CỐ Ý chỉ làm cho MySQL. Đây là công
  // cụ chuyển một đợt đăng ký cũ sang hệ thống, dùng vài lần rồi thôi, mà nhà trường
  // thì chạy MySQL. Viết bản Firestore là viết cho một nền không ai dùng — nhưng
  // server.mjs phải nói rõ khi gặp nền thiếu, xem kiemNenHoTroNhapHangLoat.
  "listAllStudents", "listAllParentLinks", "nhapDangKyHangLoat",
  // Phụ huynh đổi lớp khi trùng lịch (yêu cầu giáo vụ 11/09/2026): cùng lý do — nhà
  // trường chạy MySQL; server.mjs trả 501 rõ ràng khi nền không có phương thức này.
  "doiLopPhuHuynh",
  // Màn Thông tin học sinh (15/09/2026): cùng lý do; server.mjs trả 501 qua kiemNenHoTroLienHe.
  "listStudentContacts", "lienHeCuaHocSinh", "locSoDaDoi", "capNhatLienHePhuHuynh", "themPhuHuynhChoHocSinh",
  // Màn Khai báo danh mục (10/11/2026): nhóm môn là bảng mới, Firestore không có.
  // server.mjs trả 501 qua kiemNenHoTroNhomMon, và /api/clubs vẫn chạy bình thường
  // (chỉ mất thứ tự nhóm) để cổng đăng ký của phụ huynh không bị chặn theo.
  "listClubCategories", "luuNhomMon", "xoaNhomMon", "xoaClb",
  // Thêm học sinh vào lớp từ màn Danh sách lớp CLB (10/11/2026): cùng lý do,
  // server.mjs trả 501 qua kiemNenHoTroThemHocSinh.
  "themHocSinhVaoLop",
  // Khảo sát học tiếp cuối khóa (10/12/2026): bảng mới, Firestore không có.
  // server.mjs trả 501 qua kiemNenHoTroKhaoSat.
  "listKhaoSat", "listKhaoSatTraLoi", "luuKhaoSat", "ghiTraLoiKhaoSat",
].sort();

test("khoảng lệch giữa hai kho dữ liệu không được rộng thêm", () => {
  // server.mjs gọi businessStore.x() mà không biết đang chạy nền nào. Thêm phương
  // thức cho một bên rồi quên bên kia là lỗi chỉ lộ ra khi đổi nền lưu trữ.
  const thieuOFirestore = [...tenPhuongThuc(mysql)].filter((ten) => !tenPhuongThuc(firestore).has(ten)).sort();
  const thieuOMysql = [...tenPhuongThuc(firestore)].filter((ten) => !tenPhuongThuc(mysql).has(ten)).sort();
  assert.deepEqual(thieuOFirestore, THIEU_O_FIRESTORE_DA_BIET,
    "firestore-store thiếu thêm phương thức mới so với danh sách nợ đã biết");
  // Chiều ngược lại cũng có một khoản nợ cũ: Firestore còn giữ upsertMicrosoftUser
  // của cách đăng nhập SSO đời trước, MySQL đã thay bằng findSchoolUserForLogin +
  // linkMicrosoftLogin.
  assert.deepEqual(thieuOMysql, ["upsertMicrosoftUser"],
    `mysql-store thiếu thêm phương thức mới: ${thieuOMysql.join(", ")}`);
});

test("hai phương thức mới của popup chi tiết có ở cả hai kho", () => {
  for (const ten of ["registrationDetail", "changeRegistrationStatus"]) {
    assert.ok(tenPhuongThuc(mysql).has(ten), `mysql-store thiếu ${ten}`);
    assert.ok(tenPhuongThuc(firestore).has(ten), `firestore-store thiếu ${ten}`);
  }
});
