// バリアフリー便利帳（PDF）を、書き起こしのために画像や文字データにする道具（macOS 標準の PDFKit を使う）。
// PDFの中身は含まない。新しい依存は足さない。
//
//   文字データ: osascript -l JavaScript scripts/binran-tool.js <pdf> text <ページ...>      → 各ページの文字（JSON）
//   画像（4倍）: osascript -l JavaScript scripts/binran-tool.js <pdf> png <出力先> <ページ...> → p<ページ>.png
//
// 書き起こしの手順は docs/binran-check.md。作業用の画像は Git に入れない（data-src/ 以下か一時フォルダに置く）。
ObjC.import("PDFKit");
ObjC.import("AppKit");

// osascript（JXA）が run を呼ぶので、このファイル内では未使用に見える
// eslint-disable-next-line no-unused-vars
function run(argv) {
  const doc = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(argv[0]));
  const mode = argv[1];
  if (mode === "text") {
    const out = {};
    for (let k = 2; k < argv.length; k++) {
      const i = +argv[k] - 1;
      const s = doc.pageAtIndex(i).string;
      out[i + 1] = s ? s.js : "";
    }
    return JSON.stringify(out);
  }
  if (mode === "png") {
    for (let k = 3; k < argv.length; k++) {
      const i = +argv[k] - 1;
      const pg = doc.pageAtIndex(i);
      const b = pg.boundsForBox($.kPDFDisplayBoxMediaBox);
      const scale = 4.0;
      const img = pg.thumbnailOfSizeForBox($.NSMakeSize(b.size.width * scale, b.size.height * scale), $.kPDFDisplayBoxMediaBox);
      const rep = $.NSBitmapImageRep.imageRepWithData(img.TIFFRepresentation);
      rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $()).writeToFileAtomically(`${argv[2]}/p${i + 1}.png`, true);
    }
    return "ok";
  }
  return "使い方: <pdf> text <ページ...> | <pdf> png <出力先> <ページ...>";
}
