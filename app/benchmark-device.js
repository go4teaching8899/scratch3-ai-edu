/*
 * benchmark-device.js — 探查這台機器本身：繪圖環境與攝影機。
 * 只讀裝置資訊，不做效能量測（那是 benchmark-probe.js 的事），也不判分。
 */
(function (root, factory) {
    'use strict';
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.BenchmarkDevice = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const idle = function (ms) {
        return new Promise(resolve => setTimeout(resolve, ms || 0));
    };

    // 從 WebGL 的 renderer 字串判斷實際在算圖的是獨立顯卡還是內顯。
    // 競賽規範限內顯，獨顯機的推論速度對其他隊伍不公平（2026-09 實地資料：
    // RTX 5060 系兩台 100 分 vs 內顯機 97~98）。注意 Intel Ultra 世代的內顯
    // 品牌叫「Intel Arc Graphics」，Panther Lake 起內顯也有型號（Arc B370／B390），別跟獨顯 Arc A／B5xx 系列搞混。
    const classifyGpu = function (renderer) {
        if (!renderer) return 'unknown';
        const text = String(renderer);
        // 軟體算圖（停用硬體加速或無驅動時的 fallback）要先認出來，
        // 免得字串裡的其他關鍵字誤判成實體顯示卡。
        if (/SwiftShader|llvmpipe|Software (Rasterizer|Adapter)|Microsoft Basic (Display|Render)/i.test(text)) return 'software';
        if (/NVIDIA|GeForce|RTX|GTX|Quadro/i.test(text)) return 'discrete';
        if (/Radeon\s+(RX|Pro)\b/i.test(text)) return 'discrete';
        // 獨顯 Arc：A 系列、B5xx 以上、型號帶 M 的筆電獨顯。Panther Lake 內顯叫 Arc B370／B390（B3xx 不帶 M），落到下面算內顯。
        if (/\bArc\b.{0,8}\b(?:A\d{3}M?|B[4-9]\d{2}M?|B\d{3}M)\b/i.test(text)) return 'discrete';
        if (/Intel|Iris|UHD|\bHD Graphics|Radeon|\bArc\b|Vega/i.test(text)) return 'integrated';
        return 'unknown';
    };

    const describeEnvironment = function () {
        const canvas = document.createElement('canvas');
        const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
        const info = {
            hardwareConcurrency: navigator.hardwareConcurrency || null,
            deviceMemory: typeof navigator.deviceMemory === 'number' ? navigator.deviceMemory : null,
            totalMemGb: typeof window.__totalMemGb === 'number' ? window.__totalMemGb : null,
            cpuModel: typeof window.__cpuModel === 'string' ? window.__cpuModel : null,
            gpuBlocked: window.__gpuBlocked === true,
            screen: `${screen.width}x${screen.height} @${window.devicePixelRatio}x`,
            userAgent: navigator.userAgent,
            webglVersion: null, renderer: null, vendor: null,
            gpuClass: 'unknown',
            maxTextureSize: null, floatTextures: null,
            jsHeapLimitMb: null,
        };
        if (gl) {
            info.webglVersion = (typeof WebGL2RenderingContext !== 'undefined' &&
                gl instanceof WebGL2RenderingContext) ? 'WebGL 2' : 'WebGL 1';
            const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
            if (debugInfo) {
                info.renderer = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
                info.vendor = gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL);
                info.gpuClass = classifyGpu(info.renderer);
            }
            info.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
            info.floatTextures = !!(gl.getExtension('EXT_color_buffer_float') ||
                gl.getExtension('OES_texture_float'));
            const lose = gl.getExtension('WEBGL_lose_context');
            if (lose) lose.loseContext();
        }
        if (window.performance && performance.memory) {
            info.jsHeapLimitMb = Math.round(performance.memory.jsHeapSizeLimit / 1048576);
        }
        return info;
    };

    const probeCamera = async function () {
        const started = performance.now();
        let stream = null;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            const video = document.createElement('video');
            video.muted = true; video.playsInline = true; video.srcObject = stream;
            await video.play();
            const deadline = performance.now() + 8000;
            while (!(video.videoWidth > 0) && performance.now() < deadline) await idle(80);
            const settings = stream.getVideoTracks()[0].getSettings();
            return {
                ok: video.videoWidth > 0,
                width: settings.width || video.videoWidth,
                height: settings.height || video.videoHeight,
                frameRate: settings.frameRate ? Math.round(settings.frameRate) : null,
                firstFrameMs: Math.round(performance.now() - started),
                label: stream.getVideoTracks()[0].label || '(未提供名稱)',
                error: null,
            };
        } catch (error) {
            return { ok: false, error: (error && error.name) || String(error) };
        } finally {
            if (stream) stream.getTracks().forEach(track => track.stop());
        }
    };

    return {
        describeEnvironment: describeEnvironment,
        probeCamera: probeCamera,
        classifyGpu: classifyGpu,
    };
}));
