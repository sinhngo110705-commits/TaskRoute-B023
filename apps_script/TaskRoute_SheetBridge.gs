/**
 * TaskRoute — Google Apps Script Bridge & Zero-Server Settings UI
 * Phiên bản: v2.0 (V8 Runtime)
 *
 * HƯỚNG DẪN CÀI ĐẶT CHO NGƯỜI KHÔNG CHUYÊN:
 * 1. Mở Google Sheets -> Tiện ích mở rộng (Extensions) -> Apps Script.
 * 2. Dán mã này vào Code.gs và thêm TaskRoute_Reminders.gs cùng SettingsUI.html.
 * 3. Tải lại Google Sheets và chọn Khởi tạo / Kiểm tra 7 Tab chuẩn.
 * 4. Mở Trang Cài đặt & Đổi ngành để nhập Webhook URL, Webhook Secret và chọn kênh giao việc.
 */

const SHEET_NAMES = {
  INBOX: 'Requests_Inbox',
  MEMBERS: 'Members',
  SOP: 'SOP_Library',
  TASKS: 'Task_Board',
  PENDING: 'Pending_Approval',
  ERROR: 'Error_Log',
  CONFIG: 'Config_Settings',
};

const TASKROUTE_SHEET_TITLES = {
  [SHEET_NAMES.INBOX]: 'Tiếp nhận yêu cầu',
  [SHEET_NAMES.MEMBERS]: 'Danh sách thành viên',
  [SHEET_NAMES.SOP]: 'Hướng dẫn nghiệp vụ',
  [SHEET_NAMES.TASKS]: 'Bảng phân công',
  [SHEET_NAMES.PENDING]: 'Yêu cầu cần duyệt',
  [SHEET_NAMES.ERROR]: 'Yêu cầu cần chỉnh sửa',
  [SHEET_NAMES.CONFIG]: 'Thiết lập điều phối',
};

const TASKROUTE_TIME_ZONE = 'Asia/Ho_Chi_Minh';
const REQUEST_QUEUE_LIMIT_MS = 4 * 60 * 1000;

const INDUSTRY_PRESETS = {
  club_events: {
    preset_id: 'club_events',
    org_name: 'Ban Tổ chức Sự kiện & Truyền thông (CLB / Đoàn - Hội)',
    org_context: 'Đơn vị tổ chức sự kiện và truyền thông sinh viên quy mô 5-20 người. Tiếp nhận yêu cầu hằng ngày từ nhiều ban/thành viên và điều phối đúng người, đúng tải, đúng hướng dẫn SOP.',
    max_active_tasks: 3,
    max_hours_week: 12,
    urgent_hours_threshold: 24,
    confidence_threshold: 0.75,
    dedupe_window_hours: 24,
    sensitive_keywords: 'ngân sách, tài trợ, hợp đồng, lãnh đạo, khách mời VIP, chi phí lớn, ký duyệt, khiếu nại, pháp lý',
    level_guidelines_json: JSON.stringify({
      'CTV mới': 'Viết chi tiết gồm [Checklist từng bước từ SOP] + [Template/Tài liệu tham khảo] + [3 lỗi thường gặp cần tránh] + [Mốc báo cáo tiến độ].',
      'Chuyên viên': 'Viết rõ mục tiêu đầu ra, các bước trọng tâm cần lưu ý và tiêu chuẩn bàn giao.',
      'Trưởng nhóm': 'Viết súc tích theo dạng Brief điều hành: Mục tiêu, KPI nghiệm thu và các điểm cần kiểm soát.',
    }),
  },
  marketing_team: {
    preset_id: 'marketing_team',
    org_name: 'Đội ngũ Digital Marketing & Content Agency',
    org_context: 'Nhóm vận hành chiến dịch Digital Marketing (Content, Thiết kế, Ads, Video ngắn, Seeding). Tiếp nhận brief từ khách hàng/Account hằng ngày và phân bổ đúng người phụ trách theo năng lực và tải tuần.',
    max_active_tasks: 4,
    max_hours_week: 20,
    urgent_hours_threshold: 18,
    confidence_threshold: 0.75,
    dedupe_window_hours: 24,
    sensitive_keywords: 'ngân sách ads, báo giá, hợp đồng, thanh toán, khách hàng VIP, khiếu nại, khủng hoảng truyền thông, bản quyền',
    level_guidelines_json: JSON.stringify({
      'CTV mới': 'Ghi rõ [Brief mẫu] + [Checklist 4 bước triển khai] + [3 lỗi brand guideline hay sai] + [Thời điểm gửi nháp].',
      'Chuyên viên': 'Nêu rõ thông điệp chính, định dạng bàn giao, kênh đăng và tiêu chí nghiệm thu.',
      'Trưởng nhóm': 'Tóm tắt ngắn gọn mục tiêu chiến dịch, KPI chuyển đổi và đầu mối duyệt cuối.',
    }),
  },
  hr_admin: {
    preset_id: 'hr_admin',
    org_name: 'Phòng Nhân sự & Hành chính Vận hành (HR / Admin)',
    org_context: 'Bộ phận Nhân sự và Hành chính tiếp nhận đề xuất tuyển dụng, onboarding nhân sự mới, chuẩn bị hồ sơ, chấm công, văn phòng phẩm và hậu cần nội bộ hằng ngày.',
    max_active_tasks: 4,
    max_hours_week: 16,
    urgent_hours_threshold: 24,
    confidence_threshold: 0.8,
    dedupe_window_hours: 24,
    sensitive_keywords: 'lương, thưởng, kỷ luật, sa thải, hợp đồng lao động, bảo mật, hồ sơ cá nhân, khiếu nại, thanh toán',
    level_guidelines_json: JSON.stringify({
      'CTV mới': 'Cung cấp từng bước quy trình nội bộ, biểu mẫu đính kèm, lưu ý bảo mật thông tin và thời hạn kiểm tra.',
      'Chuyên viên': 'Nêu rõ đầu việc hành chính cần hoàn tất, chứng từ đối soát và hạn bàn giao.',
      'Trưởng nhóm': 'Brief điều hành gồm phạm vi phê duyệt, rủi ro tuân thủ cần rà soát và KPI hoàn thành.',
    }),
  },
};

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🚀 TaskRoute')
    .addItem('Xử lý dòng đang chọn', 'runSelectedRow')
    .addItem('Xử lý yêu cầu đang chờ', 'runAllPendingBatch')
    .addSeparator()
    .addItem('Thiết lập điều phối', 'openSettingsModal')
    .addItem('Kiểm tra các trang làm việc', 'setupStandardSheets')
    .addItem('Kiểm tra kết nối xử lý yêu cầu', 'testWebhookConnection')
    .addItem('Bật nhận yêu cầu từ Google Form', 'installFormSubmitTrigger')
    .addSeparator()
    .addItem('Xem trước nhắc hạn', 'previewTaskReminders')
    .addItem('Bật nhắc hạn mỗi giờ', 'installTaskReminderTrigger')
    .addItem('Tắt nhắc hạn', 'disableTaskReminderTrigger')
    .addToUi();
}

/**
 * Hỗ trợ mở Trang Setting dưới dạng Web App độc lập (không cần server riêng).
 */
function doGet() {
  return HtmlService.createTemplateFromFile('SettingsUI')
    .evaluate()
    .setTitle('TaskRoute — Trang Cài đặt & Tùy biến Ngành')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function openSettingsModal() {
  const html = HtmlService.createTemplateFromFile('SettingsUI')
    .evaluate()
    .setWidth(720)
    .setHeight(640);
  SpreadsheetApp.getUi().showModalDialog(html, 'Thiết lập điều phối TaskRoute');
}

function onFormSubmit(e) {
  if (!e || !e.range) return;
  const source = e.range.getSheet();
  const rowIndex = e.range.getRow();
  if (rowIndex <= taskRouteHeaderRow_(source)) return;

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    enqueueFormRequest_(source, rowIndex);
    SpreadsheetApp.flush();
  } catch (err) {
    console.error(`TaskRoute Form, dòng ${rowIndex}: ${err.message}`);
    throw err;
  } finally {
    lock.releaseLock();
  }
}

function enqueueFormRequest_(source, rowIndex) {
  const inbox = getTaskRouteSheet_(source.getParent(), SHEET_NAMES.INBOX);
  if (!inbox) throw new Error('Chưa có trang Tiếp nhận yêu cầu.');
  const inboxHeaders = readTaskRouteHeaders_(inbox);
  const idColumn = inboxHeaders.indexOf('request_id') + 1;
  const statusColumn = inboxHeaders.indexOf('sync_status') + 1;
  if (!idColumn || !statusColumn) throw new Error('Trang Tiếp nhận yêu cầu thiếu cột Mã yêu cầu hoặc Trạng thái xử lý.');

  if (source.getSheetId() === inbox.getSheetId()) {
    const status = inbox.getRange(rowIndex, statusColumn);
    if (status.getValue()) return;
    const id = inbox.getRange(rowIndex, idColumn);
    if (!id.getValue()) id.setValue(`REQ-${Utilities.getUuid()}`);
    status.setValue('PENDING');
    return;
  }

  const sourceHeaders = readTaskRouteHeaders_(source).map(normalizeTaskRouteLabel_);
  const requestIndex = sourceHeaders.findIndex((label) => ['raw_request', 'noi dung yeu cau', 'yeu cau'].includes(label));
  if (requestIndex < 0) return;
  const values = source.getRange(rowIndex, 1, 1, sourceHeaders.length).getValues()[0];
  const field = (...labels) => values[sourceHeaders.findIndex((label) => labels.includes(label))] ?? '';
  const submittedAt = field('created_at', 'timestamp', 'dau thoi gian') || new Date();
  const submissionStamp = submittedAt instanceof Date ? submittedAt.getTime() : String(submittedAt);
  const requestId = `REQ-FORM-${source.getSheetId()}-${rowIndex}-${submissionStamp}`;
  const lastRow = inbox.getLastRow();
  const headerRow = taskRouteHeaderRow_(inbox);
  if (lastRow > headerRow && inbox.getRange(headerRow + 1, idColumn, lastRow - headerRow, 1)
    .createTextFinder(requestId).matchEntireCell(true).findNext()) return;

  const row = {
    request_id: requestId,
    created_at: submittedAt,
    requester_anon: field('requester_anon', 'nguoi gui', 'ho va ten', 'email address', 'dia chi email'),
    channel: 'Google Form',
    raw_request: values[requestIndex],
    deadline: field('deadline', 'han chot', 'han ban giao'),
    priority_hint: field('priority_hint', 'muc uu tien') || 'Bình thường',
    sync_status: 'PENDING',
    sync_note: 'Chờ điều phối viên xử lý',
  };
  inbox.appendRow(inboxHeaders.map((key) => safeTaskRouteCell_(row[key])));
}

function getTaskRouteSheet_(spreadsheet, canonicalName) {
  return spreadsheet.getSheetByName(TASKROUTE_SHEET_TITLES[canonicalName]) || spreadsheet.getSheetByName(canonicalName);
}

function taskRouteHeaderRow_(sheet) {
  return Object.values(TASKROUTE_SHEET_TITLES).includes(sheet.getName()) ? 2 : 1;
}

function readTaskRouteRows_(sheet) {
  return sheet.getDataRange().getValues().slice(taskRouteHeaderRow_(sheet) - 1);
}

function readTaskRouteHeaders_(sheet) {
  const width = sheet.getLastColumn();
  return width ? sheet.getRange(taskRouteHeaderRow_(sheet), 1, 1, width).getValues()[0].map((value) => String(value).trim()) : [];
}

function normalizeTaskRouteLabel_(value) {
  return String(value ?? '').trim().toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
}

function safeTaskRouteCell_(value) {
  if (typeof value === 'string' && /^\s*=/.test(value)) {
    return `'${value}`;
  }
  return value ?? '';
}

function installFormSubmitTrigger() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach((t) => {
    if (t.getHandlerFunction() === 'onFormSubmit') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('onFormSubmit').forSpreadsheet(ss).onFormSubmit().create();
  ui.alert('Đã bật nhận Google Form. Yêu cầu mới sẽ vào hàng chờ để điều phối viên xử lý.');
}

function runSelectedRow() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getActiveSheet();
  const inbox = getTaskRouteSheet_(ss, SHEET_NAMES.INBOX);
  if (!inbox || sheet.getSheetId() !== inbox.getSheetId()) {
    ui.alert(`Vui lòng chọn một dòng dữ liệu trong trang ${TASKROUTE_SHEET_TITLES[SHEET_NAMES.INBOX]}.`);
    return;
  }

  const rowIndex = sheet.getActiveCell().getRow();
  if (rowIndex <= taskRouteHeaderRow_(sheet)) {
    ui.alert('Vui lòng chọn một dòng dữ liệu bên dưới tiêu đề.');
    return;
  }

  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(1000)) {
    ui.alert('TaskRoute đang xử lý một đợt khác.');
    return;
  }
  let result;
  try {
    const headers = readTaskRouteHeaders_(sheet);
    result = dispatchRowToN8n_(sheet, rowIndex, 'sheet_manual_single', headers, true);
  } finally {
    lock.releaseLock();
  }
  ui.alert(result.ok
    ? [`Đã xử lý dòng ${rowIndex} · ${result.lane}`, result.warning].filter(Boolean).join('\n')
    : `Dòng ${rowIndex}: ${result.error}`);
}

function runAllPendingBatch() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = getTaskRouteSheet_(ss, SHEET_NAMES.INBOX);
  if (!sheet) {
    ui.alert(`Chưa có trang ${TASKROUTE_SHEET_TITLES[SHEET_NAMES.INBOX]}. Hãy chọn Kiểm tra các trang làm việc.`);
    return;
  }

  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(1000)) {
    ui.alert('TaskRoute đang xử lý một đợt khác.');
    return;
  }

  const counts = { GREEN: 0, YELLOW: 0, RED: 0, failed: 0, warnings: 0 };
  const startedAt = Date.now();
  let remaining = 0;
  let failure = '';
  try {
    const [header, ...rows] = readTaskRouteRows_(sheet);
    const headers = header.map((value) => String(value).trim());
    const queue = orderQueuedRequests_(headers, rows, taskRouteHeaderRow_(sheet) + 1);
    remaining = queue.length;
    for (const entry of queue) {
      if (Date.now() - startedAt >= REQUEST_QUEUE_LIMIT_MS) break;
      const result = dispatchRowToN8n_(sheet, entry.rowIndex, 'sheet_batch', headers);
      remaining--;
      if (!result.ok) {
        counts.failed++;
        failure = result.error;
        break;
      }
      counts[result.lane]++;
      if (result.warning) counts.warnings++;
    }
  } finally {
    lock.releaseLock();
  }
  const summary = `Xanh: ${counts.GREEN} · Vàng: ${counts.YELLOW} · Đỏ: ${counts.RED}\nLỗi: ${counts.failed} · Cảnh báo gửi tin: ${counts.warnings} · Còn chờ: ${remaining}`;
  ui.alert(failure ? `${summary}\n${failure}` : summary);
}

function isQueuedRequest_(headers, values) {
  const status = String(values[headers.indexOf('sync_status')] || '').trim().toUpperCase();
  const lane = String(values[headers.indexOf('lane_result')] || '').trim().toUpperCase();
  const requestFields = ['request_id', 'created_at', 'requester_anon', 'raw_request', 'deadline'];
  return lane !== 'GREEN' && lane !== 'YELLOW' && ['', 'PENDING', 'RETRY'].includes(status)
    && requestFields.some((key) => String(values[headers.indexOf(key)] ?? '').trim());
}

function orderQueuedRequests_(headers, rows, firstDataRow = 2) {
  const deadlineIndex = headers.indexOf('deadline');
  const priorityIndex = headers.indexOf('priority_hint');
  return rows.map((values, index) => ({ rowIndex: index + firstDataRow, values }))
    .filter((entry) => isQueuedRequest_(headers, entry.values))
    .map((entry) => ({
      rowIndex: entry.rowIndex,
      deadline: taskRouteDeadline_(entry.values[deadlineIndex])?.timestamp ?? Infinity,
      urgent: /khan|gap|urgent/.test(normalizeTaskRouteLabel_(entry.values[priorityIndex])),
    }))
    .sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.deadline - b.deadline || a.rowIndex - b.rowIndex);
}

function taskRouteDeadline_(value) {
  let date = value instanceof Date ? Utilities.formatDate(value, TASKROUTE_TIME_ZONE, 'yyyy-MM-dd') : String(value ?? '').trim();
  const vietnameseDate = date.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (vietnameseDate) {
    const [, day, month, year] = vietnameseDate;
    date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const timestamp = Date.parse(`${date}T09:00:00+07:00`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date) return null;
  return { date, timestamp };
}

function testWebhookConnection() {
  const ui = SpreadsheetApp.getUi();
  const cfg = getWebhookConfig_();
  if (!cfg.url) {
    ui.alert('Chưa cấu hình N8N_WEBHOOK_URL. Hãy mở "⚙️ Trang Cài đặt & Đổi ngành" để nhập URL Webhook.');
    return;
  }

  try {
    const resp = UrlFetchApp.fetch(cfg.url, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-taskroute-secret': cfg.secret || '' },
      payload: JSON.stringify({
        event: 'ping',
        source: 'apps_script_healthcheck',
        spreadsheet_id: SpreadsheetApp.getActiveSpreadsheet().getId(),
        timestamp: new Date().toISOString(),
      }),
      muteHttpExceptions: true,
    });
    ui.alert(`Phản hồi từ n8n: HTTP ${resp.getResponseCode()}\n${resp.getContentText().slice(0, 300)}`);
  } catch (err) {
    ui.alert(`Không kết nối được tới n8n: ${err.message}`);
  }
}

function dispatchRowToN8n_(sheet, rowIndex, sourceType, headers, allowCorrection = false) {
  const ss = sheet.getParent();
  const values = sheet.getRange(rowIndex, 1, 1, headers.length).getValues()[0];
  const reqIdColIdx = headers.indexOf('request_id') + 1;
  const statusColIdx = headers.indexOf('sync_status') + 1;
  const noteColIdx = headers.indexOf('sync_note') + 1;
  const laneColIdx = headers.indexOf('lane_result') + 1;
  if (!reqIdColIdx || !statusColIdx) return { ok: false, error: 'Bảng tiếp nhận thiếu cột theo dõi. Báo điều phối viên kiểm tra.' };

  const status = String(values[statusColIdx - 1] || '').trim().toUpperCase();
  const lane = String(values[laneColIdx - 1] || '').trim().toUpperCase();
  const returned = allowCorrection && status === 'RETURNED_HITL' && (lane === 'YELLOW' || lane === 'RED' || lane === '');
  const rejected = allowCorrection && status === 'REJECTED_RED' && (lane === 'RED' || lane === '');
  if (!returned && !rejected && !isQueuedRequest_(headers, values)) {
    const error = status === 'PENDING_APPROVAL'
      ? 'Yêu cầu còn chờ duyệt. Nhờ người duyệt trả lại trước khi gửi bản đã sửa.'
      : 'Dòng này chưa thể gửi. Xem trạng thái trong Kết quả điều phối.';
    return { ok: false, error };
  }

  if (returned || rejected) {
    const sender = String(values[headers.indexOf('requester_anon')] || '').trim();
    const request = String(values[headers.indexOf('raw_request')] || '').trim();
    const deadline = taskRouteDeadline_(values[headers.indexOf('deadline')]);
    if (!sender) return { ok: false, error: 'Điền người gửi rồi thử lại.' };
    if (!request) return { ok: false, error: 'Điền nội dung yêu cầu rồi thử lại.' };
    if (!deadline || deadline.timestamp <= Date.now()) {
      return { ok: false, error: 'Nhập hạn bàn giao hợp lệ chưa qua rồi thử lại.' };
    }
  }

  const cfg = getWebhookConfig_();
  if (!cfg.url) return { ok: false, error: 'Bộ xử lý chưa được kết nối. Báo điều phối viên kiểm tra Thiết lập điều phối.' };

  const payload = {
    event: 'ingest_request',
    source: sourceType,
    spreadsheet_id: ss.getId(),
    sheet_row: rowIndex,
    dispatched_at: new Date().toISOString(),
  };

  headers.forEach((h, idx) => {
    if (h) {
      const val = values[idx];
      payload[h] = val instanceof Date
        ? (h === 'deadline' ? Utilities.formatDate(val, TASKROUTE_TIME_ZONE, 'yyyy-MM-dd') : val.toISOString())
        : val;
    }
  });

  const requestId = String(payload.request_id || '').trim();
  if (returned || !requestId) {
    payload.request_id = `REQ-${Utilities.getUuid()}`;
    const idCell = sheet.getRange(rowIndex, reqIdColIdx);
    if (returned && requestId) {
      const note = [idCell.getNote(), `Yêu cầu trước khi trả lại: ${requestId}`].filter(Boolean).join('\n');
      idCell.setNote(note);
    }
    idCell.setValue(payload.request_id);
  }
  if (returned) {
    // Prior approval stays tied to the old request. The revised request needs its own decision.
    if (laneColIdx) sheet.getRange(rowIndex, laneColIdx).clearContent();
    payload.lane_result = '';
    payload.sync_status = 'RETRY';
  }
  const statusCell = sheet.getRange(rowIndex, statusColIdx);
  statusCell.setValue('PROCESSING');
  if (noteColIdx) sheet.getRange(rowIndex, noteColIdx).setValue(`Đang xử lý · ${new Date().toISOString()}`);
  SpreadsheetApp.flush();
  let outcome = 'VERIFY';
  let error = 'n8n chưa xác nhận kết quả. Kiểm tra Task_Board và lịch sử chạy trước khi đặt RETRY.';
  try {
    const response = UrlFetchApp.fetch(cfg.url, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-taskroute-secret': cfg.secret || '' },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    });

    const code = response.getResponseCode();
    if (code >= 200 && code < 300) {
      const result = JSON.parse(response.getContentText());
      if (result.ok === true && ['GREEN', 'YELLOW', 'RED'].includes(result.lane)) {
        const warning = ['FAILED', 'PARTIAL'].includes(result.notification_status)
          ? String(result.message || 'Đã lưu kết quả. Kiểm tra thông báo chưa gửi được.')
          : '';
        // Current n8n versions write the delivery outcome before responding.
        if (result.lane === 'GREEN' && !result.replayed && !result.notification_status && noteColIdx) {
          sheet.getRange(rowIndex, noteColIdx).setValue(`n8n xác nhận ${result.lane} · ${new Date().toISOString()}`);
        }
        return { ok: true, lane: result.lane, warning };
      }
    } else if (code === 409) {
      error = 'Yêu cầu này đã có đầu việc trên Task_Board. Kiểm tra trạng thái trước khi xử lý lại.';
    } else if ([401, 403, 404, 405].includes(code)) {
      outcome = 'RETRY';
      error = `Webhook từ chối yêu cầu (HTTP ${code}). Kiểm tra URL, trạng thái workflow và thông tin xác thực.`;
    } else {
      error = `Webhook trả HTTP ${code}. ${error}`;
    }
  } catch (err) {
    console.error(`TaskRoute webhook, dòng ${rowIndex}: chưa nhận được kết quả hợp lệ.`);
  }
  if (statusCell.getValue() === 'PROCESSING') {
    statusCell.setValue(outcome);
    if (noteColIdx) sheet.getRange(rowIndex, noteColIdx).setValue(error);
  }
  return { ok: false, error };
}

function getWebhookConfig_() {
  const props = PropertiesService.getScriptProperties();
  return {
    url: props.getProperty('N8N_WEBHOOK_URL') || '',
    secret: props.getProperty('N8N_WEBHOOK_SECRET') || '',
  };
}

/**
 * Đọc cấu hình hiện tại cho SettingsUI.html (không lộ raw secret).
 */
function getSettingsPayload() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cfgSheet = ensureConfigSheet_(ss);
  const rows = readTaskRouteRows_(cfgSheet);
  const map = {};

  for (let i = 1; i < rows.length; i++) {
    const key = String(rows[i][0] || '').trim();
    if (key) map[key] = rows[i][2];
  }

  const webhook = getWebhookConfig_();
  return {
    spreadsheetId: ss.getId(),
    settings: map,
    webhookUrl: webhook.url,
    hasWebhookSecret: Boolean(webhook.secret),
    presets: INDUSTRY_PRESETS,
  };
}

/**
 * Lưu cài đặt từ SettingsUI.html xuống tab Config_Settings & Script Properties.
 */
function saveSettingsFromUI(form) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cfgSheet = ensureConfigSheet_(ss);
  const data = readTaskRouteRows_(cfgSheet);

  const updates = {
    preset_id: form.preset_id || 'custom',
    org_name: form.org_name || '',
    org_context: form.org_context || '',
    max_active_tasks: Number(form.max_active_tasks) || 3,
    max_hours_week: Number(form.max_hours_week) || 12,
    urgent_hours_threshold: Number(form.urgent_hours_threshold) || 24,
    confidence_threshold: Number(form.confidence_threshold) || 0.75,
    dedupe_window_hours: Number(form.dedupe_window_hours) || 24,
    sensitive_keywords: form.sensitive_keywords || '',
    leader_telegram_chat_id: form.leader_telegram_chat_id || '',
    member_delivery_channel: form.member_delivery_channel || 'TELEGRAM',
    team_telegram_chat_id: form.team_telegram_chat_id || '',
    discord_webhook_url: form.discord_webhook_url || '',
    primary_model: form.primary_model || 'gemini-3.5-flash-lite',
    fallback_model: form.fallback_model || 'gemini-3.1-flash-lite',
    level_guidelines_json: form.level_guidelines_json || INDUSTRY_PRESETS.club_events.level_guidelines_json,
  };

  const existingKeys = new Set();
  for (let i = 1; i < data.length; i++) {
    const key = String(data[i][0] || '').trim();
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      data[i][2] = updates[key];
      existingKeys.add(key);
    }
  }

  Object.keys(updates).forEach((key) => {
    if (!existingKeys.has(key)) {
      data.push([key, key, updates[key], 'string', 'Cập nhật từ Settings UI']);
    }
  });

  cfgSheet.getRange(taskRouteHeaderRow_(cfgSheet), 1, data.length, 5).setValues(data);

  const props = PropertiesService.getScriptProperties();
  if (typeof form.webhookUrl === 'string' && form.webhookUrl.trim()) {
    props.setProperty('N8N_WEBHOOK_URL', form.webhookUrl.trim());
  }
  if (typeof form.webhookSecret === 'string' && form.webhookSecret.trim()) {
    props.setProperty('N8N_WEBHOOK_SECRET', form.webhookSecret.trim());
  }

  return { ok: true, savedAt: new Date().toLocaleString('vi-VN') };
}

/**
 * Khởi tạo đủ 7 tab chuẩn nếu người dùng mới nhân bản hoặc mở từ Sheet trắng.
 */
function setupStandardSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const schemas = {
    [SHEET_NAMES.INBOX]: ['request_id', 'created_at', 'requester_anon', 'channel', 'raw_request', 'deadline', 'priority_hint', 'sync_status', 'sync_note', 'lane_result'],
    [SHEET_NAMES.MEMBERS]: ['member_id', 'display_name_anon', 'role_group', 'level', 'skills', 'max_active_tasks', 'max_hours_week', 'active_tasks', 'active_hours', 'discord_handle_anon', 'availability_status', 'email_anon', 'telegram_id_anon'],
    [SHEET_NAMES.SOP]: ['sop_id', 'category', 'title', 'junior_checklist', 'template_ref', 'common_mistakes', 'senior_kpi'],
    [SHEET_NAMES.TASKS]: ['task_id', 'request_id', 'subtask_title', 'assignee_id', 'assignee_level', 'estimated_hours', 'deadline', 'status', 'sop_id', 'lane', 'assigned_at', 'personalized_brief'],
    [SHEET_NAMES.PENDING]: ['approval_id', 'request_id', 'subtask_title', 'proposed_assignee_id', 'backup_1_id', 'backup_2_id', 'trigger_reason', 'confidence_score', 'telegram_message_id', 'decision_status', 'decided_by', 'decided_at', 'ai_payload_json'],
    [SHEET_NAMES.ERROR]: ['error_id', 'timestamp', 'request_id', 'raw_request', 'error_code', 'error_detail', 'suggested_fix', 'notified_channel'],
  };

  Object.keys(schemas).forEach((name) => {
    let sh = getTaskRouteSheet_(ss, name);
    if (!sh) {
      sh = ss.insertSheet(name);
    }
    if (sh.getLastRow() === 0) {
      const headers = schemas[name];
      const headerRow = taskRouteHeaderRow_(sh);
      sh.getRange(headerRow, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#e8eef7');
      sh.setFrozenRows(headerRow);
    }
  });

  ensureConfigSheet_(ss);
  ensureTaskReminderColumn_(getTaskRouteSheet_(ss, SHEET_NAMES.TASKS));
  SpreadsheetApp.getUi().alert('Đã kiểm tra các trang làm việc của TaskRoute.');
}

function ensureConfigSheet_(ss) {
  let sh = getTaskRouteSheet_(ss, SHEET_NAMES.CONFIG);
  if (!sh) sh = ss.insertSheet(SHEET_NAMES.CONFIG);

  if (sh.getLastRow() === 0) {
    const preset = INDUSTRY_PRESETS.club_events;
    const rows = [
      ['setting_key', 'setting_label', 'setting_value', 'value_type', 'description'],
      ['preset_id', 'Mẫu ngành đang dùng', preset.preset_id, 'string', 'club_events | marketing_team | hr_admin | custom'],
      ['org_name', 'Tên tổ chức / Đội nhóm', preset.org_name, 'string', 'Tên nhóm vận hành'],
      ['org_context', 'Mô tả lĩnh vực & bối cảnh công việc', preset.org_context, 'string', 'Truyền trực tiếp vào AI để hiểu chuyên môn'],
      ['max_active_tasks', 'Giới hạn số việc đang làm / người', preset.max_active_tasks, 'number', 'Vượt ngưỡng -> Làn Vàng HITL'],
      ['max_hours_week', 'Giới hạn tổng giờ làm / tuần / người', preset.max_hours_week, 'number', 'Tổng giờ tối đa mỗi tuần'],
      ['urgent_hours_threshold', 'Ngưỡng việc khẩn cấp (giờ)', preset.urgent_hours_threshold, 'number', 'Deadline dưới số giờ này -> Làn Vàng HITL'],
      ['confidence_threshold', 'Ngưỡng độ tin cậy AI tối thiểu (0-1)', preset.confidence_threshold, 'number', 'Confidence thấp hơn -> Làn Vàng HITL'],
      ['dedupe_window_hours', 'Cửa sổ chống trùng lặp (giờ)', preset.dedupe_window_hours, 'number', 'Chặn trùng lặp trong khoảng giờ này'],
      ['sensitive_keywords', 'Từ khóa nhạy cảm (cách nhau dấu phẩy)', preset.sensitive_keywords, 'list', 'Chứa từ khóa này -> Làn Vàng HITL'],
      ['leader_telegram_chat_id', 'Chat ID Telegram của Leader', '', 'string', 'Nhận duyệt Làn Vàng & cảnh báo Làn Đỏ'],
      ['member_delivery_channel', 'Kênh gửi việc & deadline cho thành viên', 'TELEGRAM', 'select', 'TELEGRAM | EMAIL | DISCORD | SHEET_ONLY'],
      ['team_telegram_chat_id', 'Chat ID Telegram nhóm nhận việc', '', 'string', 'Nhóm chung hoặc fallback nếu không có DM'],
      ['discord_webhook_url', 'Discord Webhook URL (nếu chọn DISCORD)', '', 'string', 'Tùy chọn nếu dùng Discord'],
      ['primary_model', 'Model Gemini chính', 'gemini-3.5-flash-lite', 'string', 'Model mặc định Google Gemini API'],
      ['fallback_model', 'Model Gemini dự phòng', 'gemini-3.1-flash-lite', 'string', 'Model dự phòng khi quá tải'],
      ['level_guidelines_json', 'Quy chuẩn viết hướng dẫn theo cấp độ', preset.level_guidelines_json, 'json', 'Tùy biến giọng văn & checklist theo cấp độ'],
    ];
    const headerRow = taskRouteHeaderRow_(sh);
    sh.getRange(headerRow, 1, rows.length, 5).setValues(rows);
    sh.getRange(headerRow, 1, 1, 5).setFontWeight('bold').setBackground('#e8eef7');
    sh.setFrozenRows(headerRow);
  }
  return sh;
}
