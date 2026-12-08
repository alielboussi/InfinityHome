#!/usr/bin/env node
/**
 * One-off / ops: credit Warehouse Floor 2 qty for a quote line assembly (same SKU).
 *
 *   node scripts/creditQuoteFloor2Wip.js --quote 282 --qty 4
 *   node scripts/creditQuoteFloor2Wip.js --quote QT#282 --qty 4 --line "Medusa" --apply
 */
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '..', '.env.local') });
dotenv.config({ path: path.join(__dirname, '..', '.env') });

import { getDataClient } from '../server/lib/getDataClient.js';
import { creditFloor2ForQuoteLineHandoff } from '../server/lib/quoteProductionFloor2LineDeduct.js';
import { quoteLineFloor2AssemblyId } from '../src/utils/quoteProductionLineSet.js';
import { buildProductionLineSummaryRow } from '../src/utils/quoteProductionItemFields.js';
import { newUuid } from '../server/lib/uuid.js';

function parseArgs(argv) {
  const out = { quote: '', qty: 0, line: '', apply: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--apply') out.apply = true;
    else if (a === '--quote' && argv[i + 1]) { out.quote = String(argv[++i]).trim(); }
    else if (a === '--qty' && argv[i + 1]) { out.qty = Math.max(1, Math.floor(Number(argv[++i]) || 0)); }
    else if (a === '--line' && argv[i + 1]) { out.line = String(argv[++i]).trim(); }
  }
  return out;
}

function quoteNumberVariants(raw) {
  const s = String(raw || '').trim();
  const digits = s.replace(/^qt[#\s-]*/i, '').replace(/\D/g, '');
  const variants = new Set([s, digits, `QT#${digits}`, `QT-${digits}`].filter(Boolean));
  return [...variants];
}

async function main() {
  const { quote, qty, line, apply } = parseArgs(process.argv.slice(2));
  if (!quote || !qty) {
    console.error('Usage: node scripts/creditQuoteFloor2Wip.js --quote 282 --qty 4 [--line "name substring"] [--apply]');
    process.exit(1);
  }

  const db = getDataClient();
  const variants = quoteNumberVariants(quote);
  let quoteRow = null;
  for (const v of variants) {
    const { data } = await db.from('quotations').select('id, quote_number').eq('quote_number', v).maybeSingle();
    if (data?.id) {
      quoteRow = data;
      break;
    }
  }
  if (!quoteRow?.id) {
    const { data: rows } = await db.from('quotations').select('id, quote_number');
    quoteRow = (rows || []).find((r) => {
      const n = String(r.quote_number || '');
      return variants.some((v) => n.replace(/\s/g, '').toUpperCase() === v.replace(/\s/g, '').toUpperCase());
    }) || null;
  }
  if (!quoteRow?.id) {
    console.error(`Quote not found for ${quote}`);
    process.exit(1);
  }

  const { data: routing } = await db
    .from('quote_production_routing')
    .select('quote_id, route, metadata')
    .eq('quote_id', quoteRow.id)
    .maybeSingle();
  const meta = routing?.metadata && typeof routing.metadata === 'object' ? routing.metadata : {};

  const { data: items } = await db
    .from('quotation_items')
    .select('*')
    .eq('quotation_id', quoteRow.id)
    .order('sort_order');
  const lineNeedle = String(line || '').trim().toLowerCase();
  let picked = (items || []).find((it) => {
    if (!lineNeedle) return true;
    const summary = buildProductionLineSummaryRow(it, meta);
    return String(summary?.name || '').toLowerCase().includes(lineNeedle);
  });
  if (!picked && items?.length === 1) picked = items[0];
  if (!picked) {
    console.error('Could not identify quotation line. Pass --line "product name fragment".');
    process.exit(1);
  }

  const summary = buildProductionLineSummaryRow(picked, meta);
  let assemblyId = quoteLineFloor2AssemblyId(picked) || quoteLineFloor2AssemblyId(summary);
  if (!assemblyId) {
    const { data: runs } = await db
      .from('carpentry_production_runs')
      .select('assembly_id')
      .eq('quote_id', quoteRow.id)
      .is('completed_at', null)
      .order('created_at', { ascending: false })
      .limit(1);
    assemblyId = runs?.[0]?.assembly_id || meta.primary_assembly_id || null;
  }
  if (!assemblyId) {
    console.error('No Floor 2 assembly id on this line or active run.');
    process.exit(1);
  }

  const { data: asm } = await db
    .from('warehouse_assemblies')
    .select('id, name, family_sku')
    .eq('id', assemblyId)
    .maybeSingle();

  console.log(`Quote: ${quoteRow.quote_number} (${quoteRow.id})`);
  console.log(`Line: ${summary.name} (${picked.id})`);
  console.log(`Assembly: ${asm?.name || '—'} SKU ${asm?.family_sku || '—'} (${assemblyId})`);
  console.log(`Credit Floor 2 qty: ${qty}`);
  if (!apply) {
    console.log('Dry run — re-run with --apply to write inventory.');
    return;
  }

  const credited = await creditFloor2ForQuoteLineHandoff(db, assemblyId, qty);
  const note = {
    id: newUuid(),
    quote_id: quoteRow.id,
    item_id: picked.id,
    quantity: qty,
    assembly_id: assemblyId,
    source: 'creditQuoteFloor2Wip.js',
    registered_at: new Date().toISOString(),
  };
  const ops = Array.isArray(meta.floor2_ops_credits) ? [...meta.floor2_ops_credits] : [];
  ops.push(note);
  await db.from('quote_production_routing').update({
    metadata: { ...meta, floor2_ops_credits: ops },
    updated_at: new Date().toISOString(),
  }).eq('quote_id', quoteRow.id);

  console.log('Done.', credited);
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exit(1);
});