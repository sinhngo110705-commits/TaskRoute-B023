const TASKROUTE_REMINDER_HANDLER = 'sendDueTaskReminders';
const TASKROUTE_REMINDER_SHEET_KEY = 'TASKROUTE_REMINDER_SHEET_ID';
const TASKROUTE_REMINDER_COLUMN = 'reminder_sent_key';
const TASKROUTE_REMINDER_LIMIT = 30;

function ensureTaskReminderColumn_(sheet) {
  if (!sheet || !readTaskRouteHeaders_(sheet).includes('task_id')) {
    throw new Error('Hãy kiểm tra trang Bảng phân công trước khi bật nhắc hạn.');
  }
  const existing = readTaskRouteHeaders_(sheet).indexOf(TASKROUTE_REMINDER_COLUMN) + 1;
  if (existing) return existing;
  const column = sheet.getLastColumn() + 1;
  if (column > sheet.getMaxColumns()) sheet.insertColumnAfter(sheet.getMaxColumns());
  const headerRow = taskRouteHeaderRow_(sheet);
  sheet.getRange(headerRow, column).setValue(TASKROUTE_REMINDER_COLUMN).setFontWeight('bold');
  if (headerRow === 2) sheet.getRange(1, column).setValue('Mã nhắc hạn').setFontWeight('bold');
  return column;
}

function installTaskReminderTrigger() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const ui = SpreadsheetApp.getUi();
  const channel = taskReminderDelivery_(spreadsheet);
  if (!['EMAIL', 'TELEGRAM'].includes(channel)) {
    ui.alert('Chọn EMAIL hoặc TELEGRAM trong Trang Cài đặt để bật nhắc hạn.');
    return;
  }
  if (channel === 'TELEGRAM' && !taskReminderTelegramToken_()) {
    ui.alert('Thêm TASKROUTE_TELEGRAM_BOT_TOKEN trong Script Properties để bật nhắc Telegram.');
    return;
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ensureTaskReminderColumn_(getTaskRouteSheet_(spreadsheet, SHEET_NAMES.TASKS));
    const props = PropertiesService.getScriptProperties();
    const owner = Session.getEffectiveUser().getEmail();
    const savedOwner = props.getProperty('TASKROUTE_REMINDER_OWNER');
    if (savedOwner && savedOwner !== owner) throw new Error('Tài khoản đã bật lịch cần tắt lịch trước khi chuyển người quản lý.');
    const hasTrigger = ScriptApp.getProjectTriggers().some((trigger) => trigger.getHandlerFunction() === TASKROUTE_REMINDER_HANDLER);
    if (!hasTrigger) ScriptApp.newTrigger(TASKROUTE_REMINDER_HANDLER).timeBased().everyHours(1).create();
    props.setProperty(TASKROUTE_REMINDER_SHEET_KEY, spreadsheet.getId());
    props.setProperty('TASKROUTE_REMINDER_OWNER', owner);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  ui.alert(`Đã bật kiểm tra nhắc hạn mỗi giờ qua ${channel}. Lịch chạy trên Google.`);
}

function disableTaskReminderTrigger() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const owner = props.getProperty('TASKROUTE_REMINDER_OWNER');
    if (owner && owner !== Session.getEffectiveUser().getEmail()) throw new Error('Hãy tắt lịch bằng tài khoản đã bật.');
    ScriptApp.getProjectTriggers()
      .filter((trigger) => trigger.getHandlerFunction() === TASKROUTE_REMINDER_HANDLER)
      .forEach((trigger) => ScriptApp.deleteTrigger(trigger));
    props.deleteProperty(TASKROUTE_REMINDER_SHEET_KEY);
    props.deleteProperty('TASKROUTE_REMINDER_OWNER');
  } finally {
    lock.releaseLock();
  }
  SpreadsheetApp.getUi().alert('Đã tắt lịch nhắc hạn.');
}

function previewTaskReminders() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const channel = taskReminderDelivery_(spreadsheet);
  if (!['EMAIL', 'TELEGRAM'].includes(channel)) {
    SpreadsheetApp.getUi().alert('Chọn EMAIL hoặc TELEGRAM trong Trang Cài đặt để xem trước nhắc hạn.');
    return;
  }
  const { candidates, missingRecipient } = getTaskReminderCandidates_(spreadsheet, channel, Date.now());
  const lines = candidates.slice(0, 8).map((task) => `${task.id} · ${task.title} · ${task.date}`);
  const summary = `Qua ${channel} · Sẵn sàng: ${candidates.length} · Thiếu địa chỉ nhận: ${missingRecipient}`;
  SpreadsheetApp.getUi().alert([summary, ...lines, 'Xem trước. Chưa gửi thông báo.'].join('\n'));
}

function taskReminderDelivery_(spreadsheet) {
  const config = getTaskRouteSheet_(spreadsheet, SHEET_NAMES.CONFIG);
  const channel = config && readTaskRouteRows_(config).find((row) => row[0] === 'member_delivery_channel')?.[2];
  return String(channel || 'TELEGRAM').trim().toUpperCase();
}

function taskReminderTelegramToken_() {
  return String(PropertiesService.getScriptProperties().getProperty('TASKROUTE_TELEGRAM_BOT_TOKEN') || '').trim();
}

function getTaskReminderCandidates_(spreadsheet, channel, now) {
  const taskSheet = getTaskRouteSheet_(spreadsheet, SHEET_NAMES.TASKS);
  const memberSheet = getTaskRouteSheet_(spreadsheet, SHEET_NAMES.MEMBERS);
  if (!taskSheet || !memberSheet) throw new Error('Thiếu trang Bảng phân công hoặc Danh sách thành viên.');
  const [taskHeader, ...taskRows] = readTaskRouteRows_(taskSheet);
  const [memberHeader, ...memberRows] = readTaskRouteRows_(memberSheet);
  const taskIndex = Object.fromEntries(taskHeader.map((name, index) => [String(name).trim(), index]));
  const memberIndex = Object.fromEntries(memberHeader.map((name, index) => [String(name).trim(), index]));
  if (['task_id', 'subtask_title', 'status', 'deadline', 'assignee_id'].some((key) => taskIndex[key] === undefined)
    || memberIndex.member_id === undefined) throw new Error('Bảng phân công hoặc Danh sách thành viên thiếu cột bắt buộc.');
  const recipientColumn = memberIndex[channel === 'EMAIL' ? 'email_anon' : 'telegram_id_anon'];
  const recipients = new Map(memberRows.map((row) => [String(row[memberIndex.member_id]).trim(), String(row[recipientColumn] ?? '').trim()]));
  const seen = new Set();
  const candidates = [];
  let missingRecipient = 0;
  for (const [index, row] of taskRows.entries()) {
    const id = String(row[taskIndex.task_id] ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (!['dang lam', 'in progress', 'in_progress', 'open', 'todo'].includes(normalizeTaskRouteLabel_(row[taskIndex.status]))) continue;
    const deadline = taskRouteDeadline_(row[taskIndex.deadline]);
    if (!deadline || deadline.timestamp <= now || deadline.timestamp > now + 24 * 60 * 60 * 1000) continue;
    const memberId = String(row[taskIndex.assignee_id] ?? '').trim();
    const key = `${memberId}|${deadline.date}`;
    if (row[taskIndex[TASKROUTE_REMINDER_COLUMN]] === key) continue;
    const recipient = recipients.get(memberId) || '';
    const validRecipient = channel === 'EMAIL' ? /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(recipient) : /^\d+$/.test(recipient);
    if (!validRecipient) {
      missingRecipient++;
      continue;
    }
    candidates.push({ id, title: String(row[taskIndex.subtask_title] || id), row: index + taskRouteHeaderRow_(taskSheet) + 1, key, recipient, ...deadline });
  }
  candidates.sort((a, b) => a.timestamp - b.timestamp || a.row - b.row);
  return { candidates, missingRecipient, taskSheet };
}

function sendDueTaskReminders() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const id = PropertiesService.getScriptProperties().getProperty(TASKROUTE_REMINDER_SHEET_KEY);
    if (!id) return;
    const spreadsheet = SpreadsheetApp.openById(id);
    const channel = taskReminderDelivery_(spreadsheet);
    if (!['EMAIL', 'TELEGRAM'].includes(channel)) return;
    const token = channel === 'TELEGRAM' ? taskReminderTelegramToken_() : '';
    if (channel === 'TELEGRAM' && !token) throw new Error('Thiếu TASKROUTE_TELEGRAM_BOT_TOKEN.');
    const { candidates, missingRecipient, taskSheet } = getTaskReminderCandidates_(spreadsheet, channel, Date.now());
    if (missingRecipient) console.warn(`TaskRoute: ${missingRecipient} task sắp đến hạn thiếu địa chỉ ${channel}.`);
    if (!candidates.length) return;
    const sentColumn = ensureTaskReminderColumn_(taskSheet);
    const sendLimit = channel === 'EMAIL' ? Math.min(TASKROUTE_REMINDER_LIMIT, MailApp.getRemainingDailyQuota()) : TASKROUTE_REMINDER_LIMIT;
    const failed = [];
    for (const task of candidates.slice(0, sendLimit)) {
      try {
        deliverTaskReminder_(task, channel, token);
        taskSheet.getRange(task.row, sentColumn).setValue(task.key);
        SpreadsheetApp.flush();
      } catch (err) {
        failed.push(task.id);
      }
    }
    if (failed.length) throw new Error(`Không xác nhận được nhắc hạn cho ${failed.join(', ')}. Các mục chưa lưu dấu sẽ được thử lại.`);
  } catch (err) {
    console.error(`TaskRoute nhắc hạn: ${err.message}`);
    throw err;
  } finally {
    lock.releaseLock();
  }
}

function deliverTaskReminder_(task, channel, token) {
  const subject = `[TaskRoute] Sắp đến hạn · ${task.id}`;
  const body = `${task.title}\nMã việc: ${task.id}\nHạn: 09:00 ngày ${task.date} (giờ Việt Nam)`;
  if (channel === 'EMAIL') {
    MailApp.sendEmail({ to: task.recipient, subject, body });
    return;
  }
  const response = UrlFetchApp.fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ chat_id: task.recipient, text: `${subject}\n${body}`.slice(0, 4000) }),
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 200 || JSON.parse(response.getContentText()).ok !== true) {
    throw new Error('Telegram chưa xác nhận đã gửi.');
  }
}
