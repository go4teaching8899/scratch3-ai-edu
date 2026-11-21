/*
 * benchmark-competition.js — 競賽合規檢查。
 *
 * 「分數」與「硬體合規」是兩個維度：2026-09 實地資料顯示 i3/8GB 的現代機器
 * 也能拿 97 分——效能指數九成量的是內顯世代，這是正確量測不是 bug——所以
 * 競賽規格的執法不能只看分數，要逐項檢查並印在報告上。
 *
 * 規範（2026-09 主辦裁定）：A 級 85 分以上＋CPU 單核順暢＋記憶體 16GB
 * （實測 ≥15 視同 16，容忍內顯保留記憶體）＋CPU 等級 i5～i7（Ultra 5/7、
 * Ryzen 5/7 同級視同；3 系過低、9 系過高皆不合規）。獨顯不列入判定——
 * 程式運作時會直接封鎖獨顯，硬體有無獨顯不影響資格。
 *
 * 每一項 ok 是三態：true／false／null（null＝資料不足，標「請人工核對」，
 * 不自動判死）。整份 verdict：任一 false →「不符合」；無 false 但有 null →
 * 「請人工核對」；全 true →「符合」。
 * 這一層與 benchmark-score.js 一樣不碰 DOM，測試直接 require。
 */
(function (root, factory) {
    'use strict';
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.BenchmarkCompetition = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const CPU_TIER_PATTERNS = [
        { re: /\bi([3579])-\d|\bi([3579])\b/, pick: m => m[1] || m[2] },
        { re: /Ultra\s*([3579])\b/i, pick: m => m[1] },
        { re: /Ryzen\s+(?:AI\s+)?([3579])\b/i, pick: m => m[1] },
    ];

    // 從實測型號字串（主程序 os.cpus 提供，不靠填報）解析出 3/5/7/9 等級。
    const cpuTierOf = function (cpuModel) {
        if (typeof cpuModel !== 'string' || !cpuModel.trim()) return null;
        for (const pattern of CPU_TIER_PATTERNS) {
            const match = cpuModel.match(pattern.re);
            if (match) return Number(pattern.pick(match));
        }
        return null;
    };

    const competitionCheck = function (grade, environment) {
        const env = environment || {};
        const byKey = {};
        (grade.parts || []).forEach(function (part) { byKey[part.key] = part; });
        const items = [];

        items.push({
            label: '效能等級 A（85 分以上）',
            ok: grade.tier === 'A' && typeof grade.index === 'number' && grade.index >= 85,
            note: `本機：${grade.tier} 級／${grade.index === null || grade.index === undefined ? '—' : grade.index} 分`,
        });

        const cpuPart = byKey.cpuSingleMs;
        const cpuVerdict = cpuPart ? cpuPart.verdict : '未測';
        items.push({
            label: 'CPU 單核心速度「順暢」',
            ok: cpuVerdict === '未測' ? null : cpuVerdict === '順暢',
            note: cpuVerdict === '未測' ? '未測，請用新版重測' : `本機：${cpuVerdict}`,
        });

        const mem = env.totalMemGb;
        items.push({
            label: '記憶體 16 GB 以上',
            ok: typeof mem === 'number' ? mem >= 15 : null,
            note: typeof mem === 'number'
                ? `實測 ${mem} GB${mem >= 15 && mem < 16 ? '（差額屬內顯保留，視同 16）' : ''}`
                : '無實測值，請人工核對',
        });

        // 顯示晶片「不」列入合規項目（2026-09-23 主辦裁定）：程式運作時本來就會
        // 封鎖獨顯（雙顯卡機轉內顯、只有獨顯的機器轉 CPU），所以硬體有無獨顯
        // 不影響資格——獨顯-only 機被封鎖後量出來的分數自然過不了第 1 項，
        // 不需要另外判。實際在算圖的晶片仍列在報告「硬體環境」供人工參考。

        const cpuTier = cpuTierOf(env.cpuModel);
        items.push({
            label: 'CPU 等級 i5～i7（Ultra／Ryzen 5、7 同級視同）',
            ok: cpuTier === null ? null : (cpuTier === 5 || cpuTier === 7),
            note: cpuTier === null
                ? `型號「${env.cpuModel || '未提供'}」無法自動判定，請人工核對`
                : `實測型號：${env.cpuModel}` +
                  (cpuTier === 3 ? '（低於規範範圍）' : '') +
                  (cpuTier === 9 ? '（高於規範範圍）' : ''),
        });

        const anyFail = items.some(item => item.ok === false);
        const anyUnknown = items.some(item => item.ok === null);
        return {
            verdict: anyFail ? '不符合' : (anyUnknown ? '請人工核對' : '符合'),
            items: items,
        };
    };

    return { competitionCheck: competitionCheck, cpuTierOf: cpuTierOf };
}));
