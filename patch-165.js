/*
 * patch-165.js — 1.6.5 的 bundle 產生器（2026-11-06）= patch-164 + 兩個確認視窗：
 * (a) 關閉程式前提醒「作品與 ML2Scratch 學習資料存了沒」（main.js 的 close 事件呼叫 window.__askClose()）
 * (b) 刪除角色前確認（GUI 的 handleDeleteSprite 改成先問再刪；角色清單右鍵「刪除」與角色縮圖的 × 都走這條）
 *
 * 兩個視窗都是頁面內的 HTML 對話框，不用 window.confirm：Electron 的原生 alert／confirm
 * 關掉後輸入框會打不了字（patch-142d 把 alert 換成 toast 的同一個原因）。
 * 預設焦點在「取消」那顆按鈕：學生直接按 Enter 不會誤刪、誤關。Esc＝取消。
 *
 * 用法：node patch-165.js <輸出路徑>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OUT = process.argv[2];
if (!OUT) { console.error('用法：node patch-165.js <輸出路徑>'); process.exit(1); }

const base = path.join(require('os').tmpdir(), 'lib-164-for-165-' + process.pid + '.js');
execSync(`node "${path.join(__dirname, 'patch-164.js')}" "${base}"`, { stdio: 'inherit' });
let out = fs.readFileSync(base, 'utf8');
fs.unlinkSync(base);

const indexOfOnce = function (hay, needle, label) {
    const first = hay.indexOf(needle);
    if (first < 0) throw new Error(label + '：找不到錨點');
    if (hay.indexOf(needle, first + 1) >= 0) throw new Error(label + '：錨點不唯一');
    return first;
};

// 給老師與學生看的文字（措辭改這裡）
const TEXT = {
    closeTitle: '確定要關閉 Scratch 嗎？',
    closeBody: '關閉前請確認：\n・作品已用「檔案 → 下載到你的電腦」存好\n・ML2Scratch 訓練的資料已用「下載學習資料」積木存好\n沒有存的內容，關閉後就找不回來了。',
    closeCancel: '回去存檔',
    closeOk: '已存好，關閉',
    delTitle: '確定要刪除角色「{name}」嗎？',
    delBody: '刪除後，這個角色的造型、音效和程式積木都會一起刪掉。\n刪錯了可以馬上用「編輯 → 復原角色」救回來。',
    delCancel: '不要刪除',
    delOk: '刪除',
};

// ---- (0) 頁面內確認對話框 helper（放在 bundle 最前面，比 GUI 先定義）----
const helper = '(function(){if(typeof window==="undefined"||window.__askConfirm)return;var T=' + JSON.stringify(TEXT) + ';' +
    'window.__askConfirmText=T;' +
    'window.__askConfirm=function(o){return new Promise(function(res){' +
        'var prev=document.activeElement,done=false;' +
        'var bg=document.createElement("div");bg.setAttribute("data-ask-confirm","");' +
        'bg.style.cssText="position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;font-family:\'Microsoft JhengHei\',\'Noto Sans TC\',sans-serif";' +
        'var box=document.createElement("div");box.setAttribute("role","dialog");box.setAttribute("aria-modal","true");' +
        'box.style.cssText="background:#fff;color:#222;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.35);padding:22px 26px 18px;max-width:440px;width:calc(100% - 48px);line-height:1.6";' +
        'var h=document.createElement("div");h.textContent=o.title||"";h.style.cssText="font-size:18px;font-weight:700;margin-bottom:10px";' +
        'var p=document.createElement("div");p.textContent=o.body||"";p.style.cssText="font-size:14.5px;white-space:pre-line;margin-bottom:18px;color:#333";' +
        'var row=document.createElement("div");row.style.cssText="display:flex;justify-content:flex-end;gap:10px";' +
        'var mk=function(label,primary,danger){var b=document.createElement("button");b.type="button";b.textContent=label;' +
            'b.style.cssText="font:inherit;font-size:14.5px;padding:7px 16px;border-radius:6px;cursor:pointer;border:1px solid "+(primary?(danger?"#c0392b":"#855cd6"):"#bbb")+";background:"+(primary?(danger?"#c0392b":"#855cd6"):"#fff")+";color:"+(primary?"#fff":"#333");return b};' +
        'var no=mk(o.cancel||"取消",false,false),yes=mk(o.ok||"確定",true,!!o.danger);no.setAttribute("data-ask-cancel","");yes.setAttribute("data-ask-ok","");' +
        'var fin=function(v){if(done)return;done=true;document.removeEventListener("keydown",key,true);if(bg.parentNode)bg.parentNode.removeChild(bg);try{prev&&prev.focus&&prev.focus()}catch(e){}res(v)};' +
        'var key=function(ev){if(ev.key==="Escape"){ev.preventDefault();ev.stopPropagation();fin(false)}else if(ev.key==="Tab"){ev.preventDefault();(document.activeElement===no?yes:no).focus()}else{ev.stopPropagation()}};' +
        'no.onclick=function(){fin(false)};yes.onclick=function(){fin(true)};' +
        'bg.addEventListener("mousedown",function(ev){if(ev.target===bg)ev.preventDefault()});' +
        'row.appendChild(no);row.appendChild(yes);box.appendChild(h);box.appendChild(p);box.appendChild(row);bg.appendChild(box);' +
        '(document.body||document.documentElement).appendChild(bg);document.addEventListener("keydown",key,true);no.focus()' +
    '})};' +
    'var _closing=null;' +
    'window.__askClose=function(){if(_closing)return _closing;_closing=window.__askConfirm({title:T.closeTitle,body:T.closeBody,cancel:T.closeCancel,ok:T.closeOk}).then(function(v){_closing=null;return v});return _closing};' +
    '})();\n';
out = helper + out;
console.log('  確認對話框 helper 已加在 bundle 最前面');

// ---- (1) 刪除角色前確認 ----
{
    const anchor = '{key:"handleDeleteSprite",value:function(e){var t=this,o=this.props.vm.deleteSprite(e);this.props.dispatchUpdateRestore({restoreFun:function(){return o().then(t.handleActivateBlocksTab)},deletedItem:"Sprite"})}}';
    const at = indexOfOnce(out, anchor, 'handleDeleteSprite');
    const neu = '{key:"handleDeleteSprite",value:function(e){var t=this;' +
        'var _do=function(){var o=t.props.vm.deleteSprite(e);t.props.dispatchUpdateRestore({restoreFun:function(){return o().then(t.handleActivateBlocksTab)},deletedItem:"Sprite"})};' +
        'if(typeof window.__askConfirm!=="function")return _do();' +
        'var _T=window.__askConfirmText,_g=t.props.vm.runtime.getTargetById(e),_n=_g&&_g.getName?_g.getName():"";' +
        'window.__askConfirm({title:_T.delTitle.replace("{name}",_n),body:_T.delBody,cancel:_T.delCancel,ok:_T.delOk,danger:true}).then(function(ok){if(ok)_do()})}}';
    out = out.slice(0, at) + neu + out.slice(at + anchor.length);
    console.log('  handleDeleteSprite 改為先確認再刪除');
}

// ---- 守門 ----
{
    if (!out.startsWith('(function(){if(typeof window==="undefined"||window.__askConfirm)')) throw new Error('helper 沒放在最前面');
    if (out.split('this.props.vm.deleteSprite(').length - 1 !== 0) throw new Error('還有沒經確認的 deleteSprite 呼叫');
    if (out.split('t.props.vm.deleteSprite(e)').length - 1 !== 1) throw new Error('deleteSprite 應恰好一處');
    if (!out.includes('HandLandmarker.createFromOptions')) throw new Error('基底不是 patch-164');
    if (!out.includes('data-ml-toast')) throw new Error('基底缺 toast');
}

fs.writeFileSync(OUT, out);
console.log('完成：' + OUT + '（' + out.length + ' 字元）');
