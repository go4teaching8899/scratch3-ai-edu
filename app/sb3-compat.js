/*
 * sb3-compat.js — 載入專案時就地修補「新版 Scratch 存的 sb3」，讓這一版的
 * 積木引擎能完整畫出積木。
 *
 * 實地案例（2026-10）：Scratch 3.32 存的作品匯入後，所有角色的積木區空白、
 * 但程式照常執行。兩個互相獨立的原因：
 *
 *   1. 名稱帶有 XML 1.0 不允許的控制字元（多半是複製貼上帶進來的，肉眼看
 *      不到）。積木區是從 XML 畫出來的，任何一個變數／清單／廣播名稱有這種
 *      字元，整份 XML 就解析失敗；廣播與全域變數每個角色都會帶到，所以全部
 *      角色一起空白。
 *   2. 「停止 [這個角色的其他程式]」在 3.32 存檔時不再寫 mutation；這一版
 *      的積木引擎沒有 mutation 就把它當結尾積木，後面接了積木就拋例外，
 *      該角色載入中斷。
 *
 * 濾掉字元後，原本只靠那個隱形字元區分的兩個名稱可能變成同名：同一個角色
 * 看得到兩個同名變數會再次載入失敗，同名廣播則會互相觸發（廣播以名稱比對），
 * 所以把「被清過的那一個」改名並更新所有引用。
 *
 * 不碰 DOM、不依賴 VM：同一份程式由 patch 腳本注入 bundle、由 node 測試與
 * tools/clean-sb3-project-json.js 直接 require。任何例外都吞掉並回報 0——
 * 修補失敗不能讓載入變得比不修更糟。
 */
(function (root, factory) {
    'use strict';
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.Sb3Compat = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // XML 1.0 合法字元：#x9 | #xA | #xD | [#x20-#xD7FF] | [#xE000-#xFFFD]
    const ILLEGAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

    const VARIABLE_PRIMITIVES = { 11: true, 12: true, 13: true }; // 廣播／變數／清單

    const isObject = value => value !== null && typeof value === 'object';

    const stripped = function (text, counter) {
        const clean = text.replace(ILLEGAL, '');
        counter.removed += text.length - clean.length;
        return clean;
    };

    // 就地清掉每個字串與物件鍵裡的非法字元。
    const stripInPlace = function (node, counter) {
        if (Array.isArray(node)) {
            for (let i = 0; i < node.length; i++) {
                if (typeof node[i] === 'string') node[i] = stripped(node[i], counter);
                else stripInPlace(node[i], counter);
            }
        } else if (isObject(node)) {
            for (const key of Object.keys(node)) {
                const value = node[key];
                const cleanKey = stripped(key, counter);
                if (cleanKey !== key) delete node[key];
                node[cleanKey] = typeof value === 'string' ? stripped(value, counter) : value;
                if (isObject(value)) stripInPlace(value, counter);
            }
        }
    };

    // 名稱的讀寫：variables/lists 是 {id: [name, value]}，broadcasts 是 {id: name}。
    const nameOf = (table, id) => (Array.isArray(table[id]) ? table[id][0] : table[id]);
    const setName = function (table, id, name) {
        if (Array.isArray(table[id])) table[id][0] = name;
        else table[id] = name;
    };

    // 記下清理前哪些 id 的名稱是髒的——撞名時改的是被清過的那一個。
    const dirtyIdsIn = function (targets) {
        const dirty = {};
        for (const target of targets) {
            for (const kind of ['variables', 'lists', 'broadcasts']) {
                const table = target[kind];
                if (!isObject(table)) continue;
                for (const id of Object.keys(table)) {
                    const name = nameOf(table, id);
                    ILLEGAL.lastIndex = 0;
                    if (typeof name === 'string' && ILLEGAL.test(name)) dirty[id] = true;
                }
            }
        }
        ILLEGAL.lastIndex = 0;
        return dirty;
    };

    // 在一張表裡，把「被清過且與 taken 撞名」的項目改成 名稱_N。
    const resolveTable = function (table, taken, dirty, renamedById) {
        if (!isObject(table)) return;
        const ids = Object.keys(table);
        ids.filter(id => !dirty[id]).forEach(id => taken.add(nameOf(table, id)));
        ids.filter(id => dirty[id]).forEach(function (id) {
            const name = nameOf(table, id);
            if (!taken.has(name)) { taken.add(name); return; }
            let n = 2;
            while (taken.has(`${name}_${n}`)) n += 1;
            setName(table, id, `${name}_${n}`);
            renamedById[id] = `${name}_${n}`;
            taken.add(`${name}_${n}`);
        });
    };

    const resolveCollisions = function (targets, dirty) {
        const renamedById = {};
        const stage = targets.find(target => target.isStage);
        for (const kind of ['variables', 'lists', 'broadcasts']) {
            const stageNames = new Set();
            if (stage) resolveTable(stage[kind], stageNames, dirty, renamedById);
            for (const target of targets) {
                if (target === stage) continue;
                resolveTable(target[kind], new Set(stageNames), dirty, renamedById);
            }
        }
        return renamedById;
    };

    // 引用帶 [name, id]（欄位）或 [11|12|13, name, id, …]（輸入的原始值），以 id 比對。
    const renameReferences = function (node, renamedById) {
        if (Array.isArray(node)) {
            if (node.length === 2 && typeof node[1] === 'string' && renamedById[node[1]]) {
                node[0] = renamedById[node[1]];
            }
            if (VARIABLE_PRIMITIVES[node[0]] && renamedById[node[2]]) node[1] = renamedById[node[2]];
            node.forEach(child => renameReferences(child, renamedById));
        } else if (isObject(node)) {
            Object.keys(node).forEach(key => renameReferences(node[key], renamedById));
        }
    };

    const renameMonitors = function (monitors, renamedById) {
        if (!Array.isArray(monitors)) return;
        monitors.forEach(function (monitor) {
            if (!isObject(monitor) || !isObject(monitor.params) || !renamedById[monitor.id]) return;
            if ('VARIABLE' in monitor.params) monitor.params.VARIABLE = renamedById[monitor.id];
            if ('LIST' in monitor.params) monitor.params.LIST = renamedById[monitor.id];
        });
    };

    const restoreStopMutations = function (targets) {
        let restored = 0;
        for (const target of targets) {
            if (!isObject(target.blocks)) continue;
            for (const block of Object.values(target.blocks)) {
                if (!isObject(block) || Array.isArray(block)) continue;
                if (block.opcode !== 'control_stop' || block.mutation) continue;
                const option = block.fields && block.fields.STOP_OPTION && block.fields.STOP_OPTION[0];
                block.mutation = {
                    tagName: 'mutation', children: [],
                    hasnext: option === 'other scripts in sprite' ? 'true' : 'false',
                };
                restored += 1;
            }
        }
        return restored;
    };

    // json：整個專案（有 targets）或單一角色（isSingleSprite，json 本身就是角色）。
    const repairProjectJson = function (json, isSingleSprite) {
        const report = { charactersRemoved: 0, renamed: 0, stopBlocksRestored: 0 };
        try {
            if (!isObject(json)) return report;
            const targets = (isSingleSprite ? [json] : json.targets || []).filter(isObject);
            const dirty = dirtyIdsIn(targets);

            const counter = { removed: 0 };
            stripInPlace(json, counter);
            report.charactersRemoved = counter.removed;

            const renamedById = resolveCollisions(targets, dirty);
            report.renamed = Object.keys(renamedById).length;
            if (report.renamed) {
                targets.forEach(target => renameReferences(target.blocks, renamedById));
                renameMonitors(json.monitors, renamedById);
            }
            report.stopBlocksRestored = restoreStopMutations(targets);
        } catch (error) {
            if (typeof console !== 'undefined') console.warn('[sb3-compat] repair skipped:', error && error.message);
        }
        return report;
    };

    return { repairProjectJson: repairProjectJson };
}));
