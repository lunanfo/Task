/**
 * @file emby-search-modifier.js
 * @description 修改 Emby / Infuse 搜索参数，用特殊符号指定搜索类型：@ 电影、$ 剧集、# 播放列表、! 合集。
 *
 * 调试开关（DEBUG）按平台能力依次读取，因此没有 argument 槽位的 Quantumult X 也能用：
 *   1. Surge / Loon 原生参数：argument=debug=true
 *   2. Loon 新版 .lpx 对象参数：{debug: true}
 *   3. 持久化存储（Quantumult X / BoxJS）：键 emby_search_debug = "true"
 *   4. 脚本内常量 FORCE_DEBUG
 *
 * 💡 默认只对 Infuse App 生效；开启调试后对所有 App 和浏览器生效。
 *
 * 平台差异：
 *   Surge / Loon 的请求脚本通过 $done({url}) 改整条 URL；
 *   QX 的 script-request-header 只支持 $done({path})（路径 + 查询串），
 *   所以本脚本在 QX 下只改 path，效果等价（我们不涉及 scheme/host）。
 */

const STORE_KEY = "emby_search_debug";
const FORCE_DEBUG = false; // 兜底开关：改成 true 则无需任何参数

/** 跨平台读取持久化存储（QX 用 $prefs，Surge / Loon 用 $persistentStore） */
function storeRead(key) {
    try {
        if (typeof $prefs !== "undefined" && $prefs && typeof $prefs.valueForKey === "function") {
            return $prefs.valueForKey(key);
        }
        if (typeof $persistentStore !== "undefined" && $persistentStore && typeof $persistentStore.read === "function") {
            return $persistentStore.read(key);
        }
    } catch (e) { }
    return null;
}

function isTruthy(val) {
    return val === true || val === 1 || val === "1" || val === "true" || val === "开启";
}

/** 汇总各来源的调试开关 */
function readDebugFlag() {
    if (FORCE_DEBUG) return true;

    const arg = typeof $argument !== "undefined" ? $argument : null;
    if (arg && typeof arg === "object") {
        if (arg.debug !== undefined) return isTruthy(arg.debug);
    } else if (typeof arg === "string" && arg.trim()) {
        const s = arg.trim().toLowerCase();
        const m = s.match(/(?:^|[&,;])\s*debug\s*=\s*([^&,;]+)/);
        if (m) {
            const val = m[1].trim();
            if (!/\{\{\{[^}]+\}\}\}/.test(val)) return isTruthy(val);
        } else if (!/\{\{\{[^}]+\}\}\}/.test(s)) {
            if (isTruthy(s)) return true; // 只写了 true 的极简形式
        }
    }

    return isTruthy(storeRead(STORE_KEY));
}

(function main() {
    const isQX = typeof $task !== "undefined";
    const headers = ($request && $request.headers) || {};
    const DEBUG_MODE = readDebugFlag();

    // 三重 UA 安全提取 + Infuse 专属过滤
    const userAgent = (headers['User-Agent'] || headers['user-agent'] || headers['User-agent'] || "").toLowerCase();
    if (!DEBUG_MODE && userAgent.indexOf("infuse") === -1) {
        $done({});
        return;
    }

    // QX 只能改 path（路径 + 查询串）；Surge / Loon 改整条 url
    const original = isQX ? ($request.path || "") : ($request.url || "");
    if (!original) {
        $done({});
        return;
    }

    /*
     * 注意 "#"：HTTP 请求行里不会出现裸 "#"（会被当成 fragment 截断），
     * 客户端实际发送的是 %23，所以播放列表要同时匹配 %23。
     */
    const RULES = [
        { marker: 'SearchTerm=@', regex: /SearchTerm=@([^&]*)/g, itemType: 'Movie' },
        { marker: 'SearchTerm=$', regex: /SearchTerm=\$([^&]*)/g, itemType: 'Series' },
        { marker: 'SearchTerm=#', alt: 'SearchTerm=%23', regex: /SearchTerm=(?:#|%23)([^&]*)/g, itemType: 'Playlist' },
        { marker: 'SearchTerm=!', regex: /SearchTerm=!([^&]*)/g, itemType: 'BoxSet' }
    ];

    let target = original;
    for (const rule of RULES) {
        if (target.indexOf(rule.marker) === -1 && !(rule.alt && target.indexOf(rule.alt) !== -1)) continue;
        const next = target.replace(rule.regex, (match, value) => {
            return 'IncludeItemTypes=' + rule.itemType + '&SearchTerm=' + value;
        });
        if (next !== target) {
            target = next;
            break;
        }
    }

    if (target === original) {
        $done({});
    } else if (isQX) {
        $done({ path: target });
    } else {
        $done({ url: target });
    }
})();
