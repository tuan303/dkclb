// Khảo sát "con có học tiếp khóa sau không" — luật thuần.
//
// Bối cảnh: một năm chia hai khóa theo học kỳ. Gần cuối khóa, nhà trường hỏi phụ huynh
// của từng lớp xem có cho con học tiếp khóa sau không. Đủ em thì khai giảng khóa tiếp
// theo; thiếu thì mở đăng ký cho phụ huynh mới.
//
// Module thuần: không chạm CSDL, không chạm HTTP. Việc đọc dữ liệu thật và ghi nằm ở
// server.mjs, nơi có giao dịch.
//
// Ba quyết định của nhà trường được ghi lại ở đây vì chúng định hình mọi phép tính:
//   1. Quyết định theo TỪNG LỚP, không gộp các lớp cùng CLB (10/12/2026).
//   2. Bấm "Có" KHÔNG tạo đơn ngay. Đơn chỉ sinh ra một lượt khi nhà trường đã quyết
//      mở khóa tiếp — phụ huynh còn đổi ý được tới hạn trả lời, và cổng này không có
//      nút huỷ đơn cho phụ huynh.
//   3. Ngưỡng "đủ" là SĨ SỐ TỐI THIỂU của lớp, CHỤP LẠI lúc mở khảo sát chứ không đọc
//      sống: giáo vụ sửa lớp giữa chừng là con số đổi dưới chân người đang quyết định.

export const TRA_LOI = {
  co: "co",
  doiBuoi: "doi-buoi",
  chuaChac: "chua-chac",
  khong: "khong",
};

export const CAC_TRA_LOI = Object.values(TRA_LOI);

/** Câu trả lời được TÍNH vào "đủ sĩ số". "Chưa chắc" KHÔNG tính — nó chưa là cam kết. */
export const TRA_LOI_TINH_LA_HOC_TIEP = [TRA_LOI.co, TRA_LOI.doiBuoi];

export const TRANG_THAI = {
  nhap: "nhap",
  dangMo: "dang-mo",
  daDong: "da-dong",
};

export const KET_CUC = {
  chuaQuyet: "chua-quyet",
  moKhoaTiep: "mo-khoa-tiep",
  moDangKy: "mo-dang-ky",
};

export const NHAN_TRA_LOI = {
  [TRA_LOI.co]: "Có, học tiếp",
  [TRA_LOI.doiBuoi]: "Có, nhưng cần đổi buổi",
  [TRA_LOI.chuaChac]: "Chưa chắc",
  [TRA_LOI.khong]: "Không học tiếp",
};

function invalid(code, message, field) {
  const error = new Error(message);
  Object.assign(error, { status: 422, code, field, expose: true });
  return error;
}

const chu = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

export function docTraLoi(value, field = "traLoi") {
  const giaTri = chu(value);
  if (!CAC_TRA_LOI.includes(giaTri)) {
    throw invalid("TRA_LOI_KHONG_HOP_LE", "Câu trả lời không hợp lệ.", field);
  }
  return giaTri;
}

export function docGhiChu(value, field = "ghiChu") {
  const ghiChu = chu(value);
  if (ghiChu.length > 500) throw invalid("GHI_CHU_QUA_DAI", "Ghi chú tối đa 500 ký tự.", field);
  return ghiChu;
}

/**
 * Trạng thái thật của một phiếu tại thời điểm xem.
 *
 * Trạng thái lưu trong bảng chỉ nói ý định của nhà trường; hạn trả lời mới quyết định
 * phụ huynh còn bấm được hay không. Hai thứ này lệch nhau là chuyện thường: giáo vụ
 * mở phiếu rồi quên đóng.
 */
export function trangThaiThat(khaoSat, now = new Date().toISOString()) {
  if (!khaoSat) return null;
  if (khaoSat.trangThai === TRANG_THAI.nhap) return TRANG_THAI.nhap;
  if (khaoSat.trangThai === TRANG_THAI.daDong) return TRANG_THAI.daDong;
  if (khaoSat.moLuc && now < khaoSat.moLuc) return TRANG_THAI.nhap;
  if (khaoSat.dongLuc && now > khaoSat.dongLuc) return TRANG_THAI.daDong;
  return TRANG_THAI.dangMo;
}

export function dangNhanTraLoi(khaoSat, now) {
  return trangThaiThat(khaoSat, now) === TRANG_THAI.dangMo;
}

/**
 * Bảng số liệu của một phiếu.
 *
 * Ba cột thay vì hai, vì "chưa trả lời" gộp hai chuyện rất khác nhau: nhà CÓ liên hệ
 * được mà chưa bấm, và nhà KHÔNG liên hệ được (em chưa có tài khoản phụ huynh liên
 * kết, hoặc tài khoản không có email). Gộp lại là đọc "chưa trả lời" thành "không
 * muốn học" rồi đóng lớp oan.
 */
export function lapSoLieu({ emDangHoc = [], traLoi = [] }) {
  const theoEm = new Map();
  for (const item of traLoi) theoEm.set(item.studentId, item);

  const dem = { co: 0, doiBuoi: 0, chuaChac: 0, khong: 0 };
  let daTraLoi = 0;
  let chuaTraLoi = 0;
  let khongLienHeDuoc = 0;
  const dong = [];

  for (const em of emDangHoc) {
    const cau = theoEm.get(em.studentId) || null;
    const lienHeDuoc = Boolean(em.parentUserId);
    if (cau) {
      daTraLoi += 1;
      if (cau.traLoi === TRA_LOI.co) dem.co += 1;
      else if (cau.traLoi === TRA_LOI.doiBuoi) dem.doiBuoi += 1;
      else if (cau.traLoi === TRA_LOI.chuaChac) dem.chuaChac += 1;
      else if (cau.traLoi === TRA_LOI.khong) dem.khong += 1;
    } else if (lienHeDuoc) {
      chuaTraLoi += 1;
    } else {
      khongLienHeDuoc += 1;
    }
    dong.push({
      studentId: em.studentId,
      ten: em.ten || "",
      registrationId: em.registrationId || null,
      lienHeDuoc,
      coEmail: Boolean(em.email),
      traLoi: cau?.traLoi || null,
      ghiChu: cau?.ghiChu || "",
      luc: cau?.luc || null,
    });
  }

  const hocTiep = dem.co + dem.doiBuoi;
  return {
    soEm: emDangHoc.length,
    daTraLoi,
    chuaTraLoi,
    khongLienHeDuoc,
    hocTiep,
    ...dem,
    dong,
  };
}

/**
 * Đủ sĩ số hay không.
 *
 * Trả KẾT CỤC chứ không trả true/false: "chưa khai ngưỡng" khác hẳn "thiếu em", và gộp
 * hai cái đó là nói dối người đang quyết định. Sĩ số tối thiểu mặc định của hệ thống
 * là 0, nên trên dữ liệu thật rất nhiều lớp chưa khai — với ngưỡng 0 thì phép so nào
 * cũng ra "đủ", kể cả khi không em nào trả lời.
 */
export function xetDuSiSo({ hocTiep = 0, siSoToiThieu = 0, siSoToiDa = 0 }) {
  const toiThieu = Number(siSoToiThieu) || 0;
  const toiDa = Number(siSoToiDa) || 0;
  if (toiThieu <= 0) {
    return {
      ketCuc: "chua-khai-nguong",
      thieu: 0,
      vuot: 0,
      thongBao: "Lớp này chưa khai sĩ số tối thiểu, nên hệ thống không tự nói đủ hay thiếu được. Hãy khai sĩ số tối thiểu ở màn CLB & lịch học rồi mở lại khảo sát.",
    };
  }
  if (hocTiep < toiThieu) {
    return {
      ketCuc: "thieu",
      thieu: toiThieu - hocTiep,
      vuot: 0,
      thongBao: `Mới ${hocTiep}/${toiThieu} em học tiếp, còn thiếu ${toiThieu - hocTiep} em.`,
    };
  }
  const vuot = toiDa > 0 && hocTiep > toiDa ? hocTiep - toiDa : 0;
  return {
    ketCuc: vuot ? "vuot" : "du",
    thieu: 0,
    vuot,
    thongBao: vuot
      ? `${hocTiep} em học tiếp, vượt sĩ số tối đa ${toiDa} của lớp ${vuot} em. Hãy nâng sĩ số tối đa hoặc mở thêm một lớp nữa ở khóa sau.`
      : `${hocTiep}/${toiThieu} em học tiếp — đủ để khai giảng khóa tiếp theo.`,
  };
}

/**
 * Thứ tự xếp em vào lớp khóa sau khi số em học tiếp VƯỢT sĩ số tối đa.
 *
 * Ai trả lời trước được trước. Không dùng thứ tự mảng gửi lên: tiêu chí loại một học
 * sinh khỏi lớp con đang học không được phép là thứ tự phần tử trong một gói JSON —
 * nó không giải thích được với phụ huynh.
 */
export function xepTheoLucTraLoi(dong = []) {
  return dong
    .filter((item) => TRA_LOI_TINH_LA_HOC_TIEP.includes(item.traLoi))
    .slice()
    .sort((a, b) => String(a.luc || "").localeCompare(String(b.luc || "")) || String(a.studentId).localeCompare(String(b.studentId)));
}

/**
 * Kiểm trước khi cho nhà trường bấm nút quyết định.
 *
 * Chặn khi chưa khai ngưỡng, và CẢNH BÁO (không chặn) khi còn nhà không liên hệ được
 * hoặc còn nhiều nhà chưa trả lời — đóng một lớp vì "chưa ai trả lời" trong khi chưa
 * ai nhận được phiếu là quyết định sai dựa trên số liệu trống.
 */
export function xetQuyetDinh({ soLieu, siSoToiThieu, siSoToiDa, khaoSat, now }) {
  const canhBao = [];
  if (trangThaiThat(khaoSat, now) === TRANG_THAI.dangMo) {
    canhBao.push("Khảo sát còn đang mở, phụ huynh vẫn trả lời được. Nên đóng khảo sát trước khi quyết định.");
  }
  if (soLieu.khongLienHeDuoc > 0) {
    canhBao.push(`${soLieu.khongLienHeDuoc} em chưa có tài khoản phụ huynh liên kết nên gia đình không nhận được phiếu — số liệu này chưa phản ánh đủ.`);
  }
  if (soLieu.chuaTraLoi > 0) {
    canhBao.push(`${soLieu.chuaTraLoi} em liên hệ được nhưng chưa trả lời.`);
  }
  if (soLieu.chuaChac > 0) {
    canhBao.push(`${soLieu.chuaChac} em trả lời "chưa chắc" — không tính vào số học tiếp.`);
  }
  const du = xetDuSiSo({ hocTiep: soLieu.hocTiep, siSoToiThieu, siSoToiDa });
  return {
    ...du,
    canhBao,
    quyetDinhDuoc: du.ketCuc !== "chua-khai-nguong",
    goiY: du.ketCuc === "du" || du.ketCuc === "vuot" ? KET_CUC.moKhoaTiep : KET_CUC.moDangKy,
  };
}

/**
 * Địa chỉ email dùng chung cho nhiều gia đình.
 *
 * Nhà trường đã chốt thư mang tên con và tên lớp (10/12/2026). Chú thích trên chính
 * cột email nói rõ "hai vợ chồng khai chung một email là chuyện thường" — đó là cùng
 * MỘT gia đình, không sao. Nguy là một địa chỉ gắn với học sinh của HAI nhà khác nhau:
 * lúc đó thư mang tên con nhà này rơi vào hộp thư nhà kia. Báo ra trước khi gửi.
 */
export function diaChiDungChung(nguoiNhan = []) {
  const theoDiaChi = new Map();
  for (const item of nguoiNhan) {
    const email = chu(item.email).toLowerCase();
    if (!email) continue;
    if (!theoDiaChi.has(email)) theoDiaChi.set(email, new Set());
    theoDiaChi.get(email).add(item.studentId);
  }
  return [...theoDiaChi.entries()]
    .filter(([, emSet]) => emSet.size > 1)
    .map(([email, emSet]) => ({ email, soEm: emSet.size }))
    .sort((a, b) => b.soEm - a.soEm);
}
