/*
 * patch-176.js — patch-175（1.7.5 的 bundle）+ 兩道保險。
 *
 *   變數或清單裡有空值（null／undefined）時，存出來的檔案會帶 null，Scratch 的格式檢查不收，
 *   作品就打不開（「所選的專案檔案載入失敗」）。1.7.3 以前的「變數設為（ML2Scratch 標籤）」會造成這種檔案。
 *   1. 存檔：空值寫成空白文字。
 *   2. 載入：檔案裡變數／清單項目的 null 先補成空白文字，再做格式檢查（已經壞掉的檔案可以直接開）。
 *
 * 用法：node patch-176.js <輸出路徑>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OUT = process.argv[2];
if (!OUT) { console.error('用法：node patch-176.js <輸出路徑>'); process.exit(1); }

const base = path.join(require('os').tmpdir(), 'lib-175-for-176-' + process.pid + '.js');
execSync(`node "${path.join(__dirname, 'patch-175.js')}" "${base}"`, { stdio: 'inherit' });
let out = fs.readFileSync(base, 'utf8');
fs.unlinkSync(base);

const count = (needle) => out.split(needle).length - 1;
const replaceOnce = function (needle, repl, label) {
    if (count(needle) !== 1) throw new Error(label + '：錨點應恰好一處，實際 ' + count(needle));
    out = out.replace(needle, () => repl);
};

// 1. 存檔（scratch-vm sb3 serializeVariables）
replaceOnce('(t.variables[o]=[n.name,n.value],n.isCloud&&t.variables[o].push(!0)):t.lists[o]=[n.name,n.value]:t.broadcasts[o]=n.value',
    '(t.variables[o]=[n.name,null==n.value?"":n.value],n.isCloud&&t.variables[o].push(!0)):' +
    't.lists[o]=[n.name,Array.isArray(n.value)?n.value.map(function(e){return null==e?"":e}):n.value]:t.broadcasts[o]=n.value',
    '存檔的變數與清單');
console.log('  存檔：變數／清單裡的空值寫成空白文字');

// 2. 載入（scratch-parser validate，格式檢查前）
const REPAIR = 'function(p){' +
    'var fix=function(g){if(!g||"object"!=typeof g)return;var v=g.variables,l=g.lists,k,i;' +
    'if(v&&"object"==typeof v&&!Array.isArray(v))for(k in v)Array.isArray(v[k])&&null===v[k][1]&&(v[k][1]="");' +
    'if(l&&"object"==typeof l&&!Array.isArray(l))for(k in l)if(Array.isArray(l[k])&&Array.isArray(l[k][1]))' +
    'for(i=0;i<l[k][1].length;i++)null===l[k][1][i]&&(l[k][1][i]="")};' +
    'if(p&&"object"==typeof p){fix(p);Array.isArray(p.targets)&&p.targets.forEach(fix)}}';
replaceOnce('e.exports=function(e,t,o){var A=n.compile(e?s:a),i=n.compile(e?l:r);return A(t)?',
    'e.exports=function(e,t,o){/*__nullfix176__*/(' + REPAIR + ')(t);var A=n.compile(e?s:a),i=n.compile(e?l:r);return A(t)?',
    '載入的格式檢查');
console.log('  載入：變數／清單項目的 null 先補成空白文字再檢查');

// ---- 守門 ----
{
    if (count('=[n.name,n.value]') !== 0) throw new Error('還有直接寫出變數值的存檔寫法');
    if (count('/*__nullfix176__*/') !== 1) throw new Error('載入修補應恰好一處');
    if (count('else t.counts&&t.counts[e.LABEL]>0&&') !== 1) throw new Error('缺 1.7.5 重置檢查');
    if (!out.startsWith('/*__autosave169__*/(function pageHelper()')) throw new Error('缺 1.6.9 自動儲存 helper');
}

fs.writeFileSync(OUT, out);
console.log('完成：' + OUT + '（' + out.length + ' 字元）');
