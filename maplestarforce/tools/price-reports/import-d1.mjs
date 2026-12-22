// Offline only. Use a private SQLite copy of the two pricing tables as input.
// Do not import the D1 state, session tables or any authentication material.
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { existsSync } from "node:fs";
import { openSamples, transaction } from "./samples.mjs";
import { dayOf, DAY } from "./statistics.mjs";
import { validPrice } from "../../src/shared/price-reports.js";

export function importReports(source, target, now) {
  source.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;");
  const sample = target.prepare("INSERT OR IGNORE INTO samples VALUES (?,?,'미지정',?,?,?,?,?)");
  const archive = target.prepare("INSERT OR IGNORE INTO snapshots VALUES (?,?,?)");
  return transaction(target,()=>{
    let samples=0, days=0;
    const priceRows=source.prepare(`SELECT day,tool,item,actor,time,price,hits
      FROM price_report_samples WHERE time>? AND time<=?`);
    for (const row of priceRows.iterate(now-4*DAY,now)) {
      const {day,tool,item,actor,time,price,hits}=row;
      if (day!==dayOf(time) || !validPrice(tool,item,price) || !/^[a-f0-9]{64}$/.test(actor)
        || !Number.isSafeInteger(hits) || hits<1) throw new Error("Invalid sample");
      samples+=sample.run(day,tool,item,actor,time,price,hits).changes;
    }
    const saved=source.prepare("SELECT day,time,data FROM price_report_snapshots WHERE day>=0 AND day<?");
    for (const {day,time,data} of saved.iterate(dayOf(now))) {
      const rows=JSON.parse(data);
      if (!Number.isSafeInteger(day) || !Number.isSafeInteger(time) || !Array.isArray(rows)
        || rows.some(row=>!row?.item || !row.tool || !Number.isFinite(row.price))
        || /"(?:actor|secret|client)"\s*:/.test(data)) throw new Error("Invalid daily report");
      days+=archive.run(day,time,data).changes;
    }
    return {samples,days};
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const [sourcePath,targetPath]=process.argv.slice(2);
  if (!sourcePath || !targetPath || existsSync(targetPath)) throw new Error("Provide a source and a new staging path");
  process.umask(0o077);
  const source=new DatabaseSync(sourcePath,{readOnly:true});
  const target=new DatabaseSync(targetPath);
  try {
    openSamples(target);
    console.log(importReports(source,target,Date.now()));
  } finally { source.close(); target.close(); }
}
