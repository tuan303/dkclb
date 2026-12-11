// Khảo sát "con có học tiếp khóa sau không".
//
// Ba quyết định của nhà trường được khoá lại bằng test ở đây, vì sửa nhầm một trong
// ba là quyết định khai giảng dựa trên số sai: quyết định theo TỪNG LỚP, "chưa chắc"
// KHÔNG tính là học tiếp, và ngưỡng sĩ số được CHỤP chứ không đọc sống.
import { strict as assert } from "node:assert";
import test from "node:test";
import {
  TRA_LOI, TRANG_THAI, dangNhanTraLoi, diaChiDungChung, docGhiChu, docTraLoi,
  lapSoLieu, trangThaiThat, xepTheoLucTraLoi, xetDuSiSo, xetQuyetDinh,
} from "../khao-sat.mjs";

const em = (studentId, parentUserId, ten = studentId, email = parentUserId ? "a@b.c" : "") =>
  ({ studentId, parentUserId, ten, email, registrationId: `DK-${studentId}` });
const cau = (studentId, traLoi, luc = "2026-12-01T00:00:00.000Z") => ({ studentId, traLoi, luc });

test("câu trả lời ngoài danh sách bị từ chối", () => {
  assert.equal(docTraLoi("co"), "co");
  assert.equal(docTraLoi("doi-buoi"), "doi-buoi");
  assert.throws(() => docTraLoi("maybe"), { code: "TRA_LOI_KHONG_HOP_LE" });
  assert.throws(() => docTraLoi(""), { code: "TRA_LOI_KHONG_HOP_LE" });
});

test("ghi chú có trần độ dài", () => {
  assert.equal(docGhiChu("  xin đổi sang thứ 5  "), "xin đổi sang thứ 5");
  assert.throws(() => docGhiChu("x".repeat(501)), { code: "GHI_CHU_QUA_DAI" });
});

test("trạng thái thật đi theo HẠN, không chỉ theo cờ trong bảng", () => {
  // Giáo vụ mở phiếu rồi quên đóng là chuyện thường; hạn mới là thứ quyết định
  // phụ huynh còn bấm được hay không.
  const phieu = { trangThai: TRANG_THAI.dangMo, moLuc: "2026-12-01T00:00:00.000Z", dongLuc: "2026-12-10T00:00:00.000Z" };
  assert.equal(trangThaiThat(phieu, "2026-12-05T00:00:00.000Z"), TRANG_THAI.dangMo);
  assert.equal(trangThaiThat(phieu, "2026-12-11T00:00:00.000Z"), TRANG_THAI.daDong);
  assert.equal(trangThaiThat(phieu, "2026-11-30T00:00:00.000Z"), TRANG_THAI.nhap);
  assert.equal(dangNhanTraLoi(phieu, "2026-12-11T00:00:00.000Z"), false);
});

test("phiếu đã đóng tay thì đóng, bất kể hạn còn", () => {
  const phieu = { trangThai: TRANG_THAI.daDong, moLuc: "2026-12-01T00:00:00.000Z", dongLuc: "2026-12-31T00:00:00.000Z" };
  assert.equal(dangNhanTraLoi(phieu, "2026-12-05T00:00:00.000Z"), false);
});

test("số liệu tách BA cột: đã trả lời / chưa trả lời / không liên hệ được", () => {
  // Gộp "chưa trả lời" với "không liên hệ được" là đọc một lớp chưa ai nhận được
  // phiếu thành "không ai muốn học tiếp" rồi đóng oan.
  const soLieu = lapSoLieu({
    emDangHoc: [em("1", "u1"), em("2", "u2"), em("3", null), em("4", "u4")],
    traLoi: [cau("1", TRA_LOI.co), cau("2", TRA_LOI.khong)],
  });
  assert.equal(soLieu.soEm, 4);
  assert.equal(soLieu.daTraLoi, 2);
  assert.equal(soLieu.chuaTraLoi, 1, "em 4 có phụ huynh nhưng chưa bấm");
  assert.equal(soLieu.khongLienHeDuoc, 1, "em 3 chưa có tài khoản phụ huynh liên kết");
});

test('"chưa chắc" KHÔNG tính là học tiếp', () => {
  const soLieu = lapSoLieu({
    emDangHoc: [em("1", "u1"), em("2", "u2"), em("3", "u3")],
    traLoi: [cau("1", TRA_LOI.co), cau("2", TRA_LOI.doiBuoi), cau("3", TRA_LOI.chuaChac)],
  });
  assert.equal(soLieu.hocTiep, 2, '"có" và "có nhưng đổi buổi" mới là cam kết');
  assert.equal(soLieu.chuaChac, 1);
});

test("sĩ số tối thiểu bằng 0 thì KHÔNG được nói là đủ", () => {
  // Mặc định của hệ thống là 0 và nhập Excel không có cột thì cũng là 0, nên phần
  // lớn lớp trên dữ liệu thật chưa khai ngưỡng. Với ngưỡng 0 thì phép so nào cũng
  // ra "đủ", kể cả khi không em nào trả lời.
  const ketQua = xetDuSiSo({ hocTiep: 0, siSoToiThieu: 0 });
  assert.equal(ketQua.ketCuc, "chua-khai-nguong");
  assert.match(ketQua.thongBao, /chưa khai sĩ số tối thiểu/);
});

test("thiếu / đủ / vượt nói đúng con số", () => {
  assert.deepEqual(
    (({ ketCuc, thieu }) => ({ ketCuc, thieu }))(xetDuSiSo({ hocTiep: 5, siSoToiThieu: 12 })),
    { ketCuc: "thieu", thieu: 7 },
  );
  assert.equal(xetDuSiSo({ hocTiep: 12, siSoToiThieu: 12, siSoToiDa: 20 }).ketCuc, "du");
  const vuot = xetDuSiSo({ hocTiep: 25, siSoToiThieu: 12, siSoToiDa: 20 });
  assert.equal(vuot.ketCuc, "vuot");
  assert.equal(vuot.vuot, 5);
});

test("không khai sĩ số tối đa thì không bao giờ báo vượt", () => {
  assert.equal(xetDuSiSo({ hocTiep: 100, siSoToiThieu: 5, siSoToiDa: 0 }).ketCuc, "du");
});

test("chưa khai ngưỡng thì chặn nút quyết định", () => {
  const soLieu = lapSoLieu({ emDangHoc: [em("1", "u1")], traLoi: [cau("1", TRA_LOI.co)] });
  const qd = xetQuyetDinh({ soLieu, siSoToiThieu: 0, siSoToiDa: 20, khaoSat: { trangThai: TRANG_THAI.daDong } });
  assert.equal(qd.quyetDinhDuoc, false);
});

test("quyết định kèm cảnh báo về số liệu chưa đầy đủ", () => {
  const soLieu = lapSoLieu({
    emDangHoc: [em("1", "u1"), em("2", "u2"), em("3", null)],
    traLoi: [cau("1", TRA_LOI.chuaChac)],
  });
  const qd = xetQuyetDinh({
    soLieu, siSoToiThieu: 5, siSoToiDa: 20,
    khaoSat: { trangThai: TRANG_THAI.dangMo }, now: "2026-12-05T00:00:00.000Z",
  });
  assert.equal(qd.goiY, "mo-dang-ky");
  assert.ok(qd.canhBao.some((item) => item.includes("còn đang mở")));
  assert.ok(qd.canhBao.some((item) => item.includes("chưa có tài khoản phụ huynh")));
  assert.ok(qd.canhBao.some((item) => item.includes("chưa chắc")));
});

test("vượt sĩ số thì xếp theo LÚC TRẢ LỜI, không theo thứ tự mảng", () => {
  // Tiêu chí loại một học sinh khỏi lớp con đang học không được phép là thứ tự phần
  // tử trong một gói JSON — nó không giải thích được với phụ huynh.
  const soLieu = lapSoLieu({
    emDangHoc: [em("3", "u3"), em("1", "u1"), em("2", "u2")],
    traLoi: [
      cau("3", TRA_LOI.co, "2026-12-03T00:00:00.000Z"),
      cau("1", TRA_LOI.co, "2026-12-01T00:00:00.000Z"),
      cau("2", TRA_LOI.doiBuoi, "2026-12-02T00:00:00.000Z"),
    ],
  });
  assert.deepEqual(xepTheoLucTraLoi(soLieu.dong).map((item) => item.studentId), ["1", "2", "3"]);
});

test("xếp theo lúc trả lời bỏ qua em trả lời Không và Chưa chắc", () => {
  const soLieu = lapSoLieu({
    emDangHoc: [em("1", "u1"), em("2", "u2")],
    traLoi: [cau("1", TRA_LOI.khong), cau("2", TRA_LOI.chuaChac)],
  });
  assert.deepEqual(xepTheoLucTraLoi(soLieu.dong), []);
});

test("địa chỉ email dùng cho nhiều GIA ĐÌNH khác nhau thì báo ra", () => {
  // Hai vợ chồng chung một email là cùng MỘT nhà, không sao. Nguy là một địa chỉ gắn
  // với học sinh của hai nhà khác nhau: thư mang tên con nhà này rơi vào hộp nhà kia.
  const canhBao = diaChiDungChung([
    { email: "chung@nha.vn", studentId: "hs1" },
    { email: "CHUNG@NHA.VN", studentId: "hs2" },
    { email: "rieng@nha.vn", studentId: "hs3" },
    { email: "", studentId: "hs4" },
  ]);
  assert.deepEqual(canhBao, [{ email: "chung@nha.vn", soEm: 2 }]);
});

test("cùng một em khai hai lần cùng địa chỉ thì không coi là dùng chung", () => {
  assert.deepEqual(diaChiDungChung([
    { email: "a@b.c", studentId: "hs1" },
    { email: "a@b.c", studentId: "hs1" },
  ]), []);
});
