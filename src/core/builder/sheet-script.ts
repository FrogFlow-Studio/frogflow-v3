/**
 * Код, который владелец вставляет в свою Google Таблицу (Расширения, Apps Script). Принимает
 * данные шага «Отправить в сервис» и дописывает строку: новые поля сами становятся столбцами,
 * повтор отправки узнаётся по номеру и второй строки не даёт.
 */
export const SHEET_SCRIPT = `function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(8000);
  try {
    var got = JSON.parse(e.postData.contents);
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
    var row = { "ID": got.id, "Date": got.at, "Chat": got.chat_id };
    if (got.test) row["Test"] = "test";
    for (var name in got.data) row[name] = got.data[name];

    var width = sheet.getLastColumn();
    var head = width ? sheet.getRange(1, 1, 1, width).getValues()[0].map(String) : [];
    for (var key in row) if (head.indexOf(key) < 0) head.push(key);
    sheet.getRange(1, 1, 1, head.length).setValues([head]);

    var last = sheet.getLastRow();
    if (last > 1) {
      var ids = sheet.getRange(2, head.indexOf("ID") + 1, last - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++)
        if (String(ids[i][0]) === got.id) return answer({ ok: true, row: i + 2 });
    }
    var cells = head.map(function (key) {
      var value = row[key] === undefined ? "" : String(row[key]);
      return /^([=+@]|-(?![0-9.]+$))/.test(value) ? "'" + value : value;
    });
    sheet.getRange(last + 1, 1, 1, cells.length).setValues([cells]);
    return answer({ ok: true, row: last + 1 });
  } finally {
    lock.releaseLock();
  }
}

function answer(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
`;
