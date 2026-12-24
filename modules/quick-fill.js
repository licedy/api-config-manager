// 全局 API 输入框悬浮小钥匙与智能联动快速填写模块
// 支持：主文档、高层级第三方弹窗、Open Shadow DOM、同源 iframe（如酒馆助手/前端脚本面板）
import {
    CHAT_COMPLETION_SOURCES,
    normalizeSource,
} from './current-config.js';

const FIELD_ROLES = {
    URL: 'url',
    KEY: 'key',
    MODEL: 'model',
};

const ROLE_LABELS = {
    [FIELD_ROLES.URL]: 'URL',
    [FIELD_ROLES.KEY]: '密钥',
    [FIELD_ROLES.MODEL]: '模型',
};

// 明确排除的酒馆自身非 API 输入框 ID
const EXCLUDED_IDS = new Set([
    'send_textarea',
    'character_name_pole',
    'avatar_url_pole',
    'persona_name',
    'persona_description',
    'world_editor_search',
    'character_search_bar',
    'tag_Input',
    'group_name',
]);

const EXCLUDED_CLOSEST_SELECTOR = [
    '.api_config_settings',
    '#api-config-manager',
    '#acm-quickfill-popover',
    '#acm-quickfill-btn',
    '#send_form',
].join(', ');

const ALLOWED_INPUT_TYPES = new Set([
    'text',
    'password',
    'url',
    'search',
    '',
]);

// 明确排除的模型采样参数/名称框（防止“最大 token”、“温度”、“渠道名”误匹配）
const NON_API_PARAM_RE = /(max[-_\s]*output[-_\s]*tokens?|max[-_\s]*tokens?|token[-_\s]*(limit|budget|count|num|size)|context[-_\s]*(length|size|window)|temperature|top[-_]?p|top[-_]?k|presence[-_]?penalty|frequency[-_]?penalty|timeout|渠道名|配置名|方案名|预设名|最大\s*token|输出\s*token|输入\s*token|上下文|温度|创意度|超时|思考强度)/i;

// 仅用于排除泛 URL 框里的头像/壁纸资源地址（绝不拦截明确的 API/Base URL）
const ASSET_URL_ONLY_RE = /(avatar[-_]?url|wallpaper|background[-_]?image|头像地址|壁纸地址|背景图片|封面地址)/i;

// 各类字段强语义特征
const KEY_STRONG_RE = /(api[-_\s]*key|apikey|secret[-_\s]*key|access[-_\s]*token|auth[-_\s]*token|bearer|proxy[-_\s]*password|proxy[-_\s]*key|service[-_\s]*account|llm[-_\s]*key|openai[-_\s]*key|claude[-_\s]*key|gemini[-_\s]*key|\bsk-[a-z0-9]{3,}|api\s*密钥|api\s*秘钥|接口密钥|代理密码|反代密码|服务账号|访问令牌)/i;
const KEY_WORD_RE = /(\bkey\b|\bsecret\b|\bpassword\b|\bcredential\b|密钥|秘钥|令牌|密码|凭证)/i;

const URL_STRONG_RE = /(api[-_\s]*url|base[-_\s]*url|baseurl|custom[-_\s]*url|proxy[-_\s]*url|reverse[-_\s]*proxy|server[-_\s]*url|llm[-_\s]*url|openai[-_\s]*url|endpoint|api[-_\s]*host|api[-_\s]*base|https?:\/\/|\/v1\b|反代地址|反代\s*url|接口地址|api\s*地址|端点|请求地址|代理地址|服务地址)/i;
const URL_WORD_RE = /(\burl\b|\bproxy\b|\bhost\b|\bendpoint\b|地址|反代|代理|域名)/i;

const MODEL_STRONG_RE = /(model[-_\s]*id|model[-_\s]*name|modelname|custom[-_\s]*model|llm[-_\s]*model|chat[-_\s]*model|api[-_\s]*model|openai[-_\s]*model|claude[-_\s]*model|gemini[-_\s]*model|target[-_\s]*model|sub[-_\s]*model|summary[-_\s]*model|gpt-\d|claude-\d|gemini-\d|首选模型|模型名|模型名称|模型\s*id|自定义模型|选用模型)/i;
const MODEL_WORD_RE = /(\bmodel\b|模型)/i;
const SELECT_NON_MODEL_RE = /(\bsource\b|\bprovider\b|\bmode\b|\btype\b|\bplatform\b|\badapter\b|\bformat\b|\bpreset\b|\bprofile\b|\bauth\b|\bregion\b|thinking|effort|来源|渠道|供应商|模式|类型|平台|预设|认证|区域|思考|通道)/i;

const API_CONTEXT_RE = /(api|llm|openai|claude|anthropic|gemini|vertex|makersuite|deepseek|ollama|openrouter|groq|siliconflow|chat[-_\s]*completion|endpoint|base[-_\s]*url|proxy|model|sub[-_\s]*api|secondary[-_\s]*api|渠道|副\s*api|辅助\s*api|自定义\s*api|接口|反代|模型|密钥|总结|翻译|记忆|写词|生图|连接)/i;

function isElementNode(node) {
    return Boolean(node && typeof node === 'object' && node.nodeType === 1 && typeof node.tagName === 'string');
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getElementWindow(el) {
    return el?.ownerDocument?.defaultView || window;
}

/**
 * 计算元素相对于顶层主窗口视口的绝对矩形（自动穿透同源/嵌套 iframe 累加偏移）
 */
function getViewportRect(el) {
    if (!isElementNode(el)) {
        return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    }
    const r = el.getBoundingClientRect();
    let left = r.left;
    let top = r.top;
    let curWin = getElementWindow(el);

    while (curWin && curWin !== window) {
        let frameEl = null;
        try {
            frameEl = curWin.frameElement;
        } catch {
            break;
        }
        if (!frameEl) break;

        const parentWin = curWin.parent || window;
        const frameRect = frameEl.getBoundingClientRect();
        const frameStyle = parentWin.getComputedStyle(frameEl);
        const borderLeft = parseFloat(frameStyle.borderLeftWidth) || 0;
        const borderTop = parseFloat(frameStyle.borderTopWidth) || 0;
        const padLeft = parseFloat(frameStyle.paddingLeft) || 0;
        const padTop = parseFloat(frameStyle.paddingTop) || 0;

        left += frameRect.left + borderLeft + padLeft;
        top += frameRect.top + borderTop + padTop;

        if (parentWin === curWin) break;
        curWin = parentWin;
    }

    return {
        left,
        top,
        right: left + r.width,
        bottom: top + r.height,
        width: r.width,
        height: r.height,
    };
}

function isElementVisible(el) {
    if (!isElementNode(el) || !el.isConnected) return false;
    const win = getElementWindow(el);
    const style = win.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
        return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 24 && rect.height > 12;
}

function getDeepActiveElement(doc = document) {
    let active = doc?.activeElement || null;
    while (active) {
        if (active.shadowRoot?.activeElement) {
            active = active.shadowRoot.activeElement;
            continue;
        }
        if (active.tagName === 'IFRAME') {
            try {
                const innerActive = active.contentDocument?.activeElement;
                if (innerActive) {
                    active = innerActive;
                    continue;
                }
            } catch {
                // 跨域 iframe 忽略
            }
        }
        break;
    }
    return active;
}

/**
 * 提取控件自身属性文本（不含 className，避免 Tailwind 的 bg-* / icon-* 等样式类名干扰语义）
 */
function getDirectAttrText(el) {
    const parts = [
        el.id,
        el.name,
        el.getAttribute('placeholder'),
        el.getAttribute('aria-label'),
        el.getAttribute('title'),
    ];

    if (el.dataset) {
        for (const [k, v] of Object.entries(el.dataset)) {
            parts.push(k, v);
        }
    }

    return parts.filter(Boolean).join(' ');
}

/**
 * 提取控件关联或相邻的标题/标签文本（兼容输入框右侧带“显示/眼睛/刷新/拉取列表”按钮的嵌套行结构）
 */
function getNearbyLabelText(el) {
    const doc = el.ownerDocument || document;
    const texts = [];

    if (el.labels && el.labels.length > 0) {
        for (const lbl of el.labels) {
            if (lbl?.textContent) texts.push(lbl.textContent.trim());
        }
    }

    if (el.id) {
        try {
            const escapedId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(el.id) : el.id.replace(/"/g, '\\"');
            const root = el.getRootNode && el.getRootNode() !== doc ? el.getRootNode() : doc;
            const forLabel = root.querySelector?.(`label[for="${escapedId}"]`);
            if (forLabel?.textContent) texts.push(forLabel.textContent.trim());
        } catch {
            // 忽略非法选择器
        }
    }

    const parentLabel = el.closest?.('label');
    if (parentLabel) {
        const clone = parentLabel.cloneNode(true);
        clone.querySelectorAll('input, select, textarea, button').forEach(n => n.remove());
        const t = clone.textContent?.trim();
        if (t && t.length <= 80) texts.push(t);
    }

    // 向上最多穿透 7 层单输入框包裹容器（兼容右侧带按钮的 input-row 以及 Element Plus / Naive UI 等多层包装组件）
    let probe = el;
    for (let level = 0; level < 7 && probe; level++) {
        const prev = probe.previousElementSibling;
        if (prev && /^(LABEL|SPAN|DIV|B|STRONG|SMALL|P|H[1-6])$/.test(prev.tagName)) {
            // 前置节点本身不应包含其他输入框
            if (!prev.querySelector('input, textarea, select')) {
                const t = prev.textContent?.trim();
                if (t && t.length <= 80) {
                    texts.push(t);
                    break;
                }
            }
        }
        const parent = probe.parentElement;
        if (!parent) break;
        const inputCountInParent = parent.querySelectorAll('input, textarea, select').length;
        if (inputCountInParent > 1) break;
        probe = parent;
    }

    return texts.join(' ');
}

function getContainerContextText(el) {
    const chunks = [];
    let cur = el.parentElement;
    let depth = 0;

    while (cur && depth < 5) {
        if (cur.id) chunks.push(cur.id);
        if (typeof cur.className === 'string' && cur.className) chunks.push(cur.className);
        const heading = cur.querySelector?.(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > legend, :scope > header, :scope > .inline-drawer-header, :scope > [class*="title"], :scope > [class*="header"]');
        if (heading?.textContent) {
            const ht = heading.textContent.trim();
            if (ht && ht.length <= 80) chunks.push(ht);
        }
        cur = cur.parentElement || (cur.getRootNode?.()?.host ?? null);
        depth++;
    }

    return chunks.join(' ');
}

/**
 * 识别目标表单控件属于哪类 API 字段：'url' | 'key' | 'model' | null
 */
export function detectFieldRole(el, { allowSelect = false } = {}) {
    if (!isElementNode(el)) return null;
    if (el.disabled || el.readOnly) return null;
    if (el.id && EXCLUDED_IDS.has(el.id)) return null;
    if (el.closest?.(EXCLUDED_CLOSEST_SELECTOR)) return null;
    if (el.classList?.contains('mes_edit_textarea')) return null;

    const tag = el.tagName.toUpperCase();
    const isSelect = tag === 'SELECT';
    const isTextarea = tag === 'TEXTAREA';
    const isInput = tag === 'INPUT';

    if (!isInput && !isTextarea && !(allowSelect && isSelect)) return null;

    if (isInput) {
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        if (!ALLOWED_INPUT_TYPES.has(type)) return null;
    }

    // 排除多行大段提示词/模板正文编辑框（>4 行或高度明显为多行编辑器）
    if (isTextarea) {
        const rows = Number(el.getAttribute('rows') || 0);
        if (rows > 4) return null;
        const rect = el.getBoundingClientRect();
        if (rect.height > 110) return null;
    }

    const directText = getDirectAttrText(el);
    const labelText = getNearbyLabelText(el);
    const currentVal = typeof el.value === 'string' && el.value.length <= 160 ? el.value.trim() : '';
    const fieldText = `${directText} ${labelText}`.trim();

    // 排除温度、最大 Token、超时、渠道名等非填充参数框
    if (NON_API_PARAM_RE.test(labelText) || NON_API_PARAM_RE.test(directText)) {
        return null;
    }

    // <select> 仅在明确为模型选择框时参与整套联动回填
    if (isSelect) {
        if (SELECT_NON_MODEL_RE.test(fieldText)) return null;
        if (MODEL_STRONG_RE.test(fieldText) || MODEL_WORD_RE.test(fieldText)) {
            return FIELD_ROLES.MODEL;
        }
        return null;
    }

    const isPassword = isInput && (el.getAttribute('type') || '').toLowerCase() === 'password';

    // 1. 强特征优先匹配（不受外部类名干扰）
    if (URL_STRONG_RE.test(fieldText) || /^https?:\/\/.+\/v1\b/i.test(currentVal)) {
        return FIELD_ROLES.URL;
    }
    if (KEY_STRONG_RE.test(fieldText)) {
        return FIELD_ROLES.KEY;
    }
    if (MODEL_STRONG_RE.test(fieldText)) {
        return FIELD_ROLES.MODEL;
    }

    // 2. 密码框在酒馆与第三方扩展中几乎均为 API Key / 代理密码
    if (isPassword) {
        return FIELD_ROLES.KEY;
    }

    // 3. 结合面板上下文的通用词匹配
    const contextText = getContainerContextText(el);
    const hasApiContext = API_CONTEXT_RE.test(fieldText) || API_CONTEXT_RE.test(contextText);

    if (URL_WORD_RE.test(fieldText) && !ASSET_URL_ONLY_RE.test(fieldText)) {
        if (hasApiContext || (isInput && (el.getAttribute('type') || '').toLowerCase() === 'url') || /^https?:\/\//i.test(currentVal)) {
            return FIELD_ROLES.URL;
        }
    }

    if (KEY_WORD_RE.test(fieldText) && hasApiContext) {
        return FIELD_ROLES.KEY;
    }

    if (MODEL_WORD_RE.test(fieldText) && (hasApiContext || MODEL_WORD_RE.test(labelText) || MODEL_WORD_RE.test(directText))) {
        return FIELD_ROLES.MODEL;
    }

    return null;
}

/**
 * 兼容主窗口及同源 iframe 内的原生 JS / jQuery / Vue v-model / React 受控组件赋值
 */
function setNativeFieldValue(el, value) {
    if (!isElementNode(el) || value === undefined || value === null) return false;
    const strVal = String(value);
    const win = getElementWindow(el);
    const EventCtor = win.Event || Event;
    const tag = el.tagName.toUpperCase();

    if (tag === 'SELECT') {
        const options = Array.from(el.options || []);
        let matched = options.find(opt => opt.value === strVal);
        if (!matched) {
            matched = options.find(opt => opt.value.toLowerCase() === strVal.toLowerCase());
        }
        if (matched) {
            el.value = matched.value;
        } else {
            const doc = el.ownerDocument || document;
            const injected = doc.createElement('option');
            injected.value = strVal;
            injected.textContent = strVal;
            el.appendChild(injected);
            el.value = strVal;
        }
        el.dispatchEvent(new EventCtor('input', { bubbles: true, composed: true }));
        el.dispatchEvent(new EventCtor('change', { bubbles: true, composed: true }));
        return true;
    }

    const proto = tag === 'TEXTAREA'
        ? win.HTMLTextAreaElement?.prototype
        : win.HTMLInputElement?.prototype;
    const nativeSetter = proto ? Object.getOwnPropertyDescriptor(proto, 'value')?.set : null;

    if (nativeSetter) {
        nativeSetter.call(el, strVal);
    } else {
        el.value = strVal;
    }

    // 重置 React 内部 _valueTracker，确保受控组件感知变化
    if (el._valueTracker && typeof el._valueTracker.setValue === 'function') {
        el._valueTracker.setValue('');
    }

    el.dispatchEvent(new EventCtor('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new EventCtor('change', { bubbles: true, composed: true }));
    return true;
}

/**
 * 查找当前输入框所属的最小插件/弹窗分组容器，用于整套联动填入相邻的 URL / Key / Model
 */
function findSiblingApiFields(anchorEl, anchorRole) {
    const result = {
        [FIELD_ROLES.URL]: null,
        [FIELD_ROLES.KEY]: null,
        [FIELD_ROLES.MODEL]: null,
    };
    if (anchorRole) {
        result[anchorRole] = anchorEl;
    }

    const boundarySelector = '#extensions_settings, #extensions_settings2, #right-nav-panel, #left-nav-panel';
    let cur = anchorEl.parentElement || (anchorEl.getRootNode?.() !== anchorEl.ownerDocument ? anchorEl.getRootNode() : null);
    let bestCandidates = null;
    let depth = 0;

    while (cur && depth < 8) {
        if (isElementNode(cur) && (cur.tagName.toUpperCase() === 'BODY' || cur.matches?.(boundarySelector))) {
            // 如果整个 iframe body 就是单个插件弹窗（控件数不多），允许检查一次再停
            if (cur.ownerDocument === document || cur.querySelectorAll('input, textarea, select').length > 24) {
                break;
            }
        }

        const controls = Array.from(cur.querySelectorAll?.('input, textarea, select') || []).filter(
            node => isElementVisible(node) && !node.closest?.(EXCLUDED_CLOSEST_SELECTOR)
        );

        if (controls.length > 30) break;

        const roleBuckets = {
            [FIELD_ROLES.URL]: [],
            [FIELD_ROLES.KEY]: [],
            [FIELD_ROLES.MODEL]: [],
        };

        for (const ctrl of controls) {
            const r = ctrl === anchorEl
                ? anchorRole
                : detectFieldRole(ctrl, { allowSelect: true });
            if (r && roleBuckets[r]) {
                roleBuckets[r].push(ctrl);
            }
        }

        if (
            roleBuckets[FIELD_ROLES.URL].length > 2 ||
            roleBuckets[FIELD_ROLES.KEY].length > 2 ||
            roleBuckets[FIELD_ROLES.MODEL].length > 2
        ) {
            break;
        }

        const distinctRolesCount = Object.values(roleBuckets).filter(arr => arr.length > 0).length;
        if (distinctRolesCount >= 2) {
            bestCandidates = { controls, roleBuckets };
            if (distinctRolesCount === 3) break;
        }

        if (isElementNode(cur) && cur.matches?.('dialog, form, .inline-drawer-content, .popup-content, [role="dialog"], body')) {
            break;
        }

        if (cur.parentElement) {
            cur = cur.parentElement;
        } else {
            const root = cur.getRootNode?.();
            cur = (root && root !== cur && root !== anchorEl.ownerDocument) ? root : null;
        }
        depth++;
    }

    if (!bestCandidates) return result;

    const { controls, roleBuckets } = bestCandidates;
    const anchorIdx = Math.max(0, controls.indexOf(anchorEl));

    for (const role of [FIELD_ROLES.URL, FIELD_ROLES.KEY, FIELD_ROLES.MODEL]) {
        if (result[role]) continue;
        const candidates = roleBuckets[role];
        if (!candidates || candidates.length === 0) continue;

        candidates.sort((a, b) => {
            const aIsText = a.tagName.toUpperCase() !== 'SELECT' ? 0 : 1;
            const bIsText = b.tagName.toUpperCase() !== 'SELECT' ? 0 : 1;
            if (aIsText !== bIsText) return aIsText - bIsText;
            const distA = Math.abs(controls.indexOf(a) - anchorIdx);
            const distB = Math.abs(controls.indexOf(b) - anchorIdx);
            return distA - distB;
        });

        result[role] = candidates[0];
    }

    return result;
}

/**
 * 设置 fixed 定位，仅在坐标实际变化且存在容器偏移（如 <dialog>/transform 祖先）时做一次性补偿，避免重复回流抖动
 */
function applyFixedPositionWithCompensation(el, desiredLeft, desiredTop) {
    const roundedLeft = Math.round(desiredLeft);
    const roundedTop = Math.round(desiredTop);

    if (el.__acmDesiredLeft === roundedLeft && el.__acmDesiredTop === roundedTop && el.style.left && el.style.top) {
        return;
    }

    el.__acmDesiredLeft = roundedLeft;
    el.__acmDesiredTop = roundedTop;
    el.style.left = `${roundedLeft}px`;
    el.style.top = `${roundedTop}px`;

    const actual = el.getBoundingClientRect();
    const dx = roundedLeft - actual.left;
    const dy = roundedTop - actual.top;
    if (Math.abs(dx) > 1.5 || Math.abs(dy) > 1.5) {
        el.style.left = `${Math.round(roundedLeft + dx)}px`;
        el.style.top = `${Math.round(roundedTop + dy)}px`;
    }
}

function resetCachedPosition(el) {
    el.__acmDesiredLeft = undefined;
    el.__acmDesiredTop = undefined;
}

/**
 * 检测输入框内部右侧是否已悬浮了“眼睛/清空”按钮，若有则将小钥匙自动左移避让
 */
function computeRightInsetAvoidOverlap(inputEl, inputViewportRect) {
    const baseInset = inputViewportRect.width >= 110 ? 6 : 2;
    const parent = inputEl.parentElement;
    if (!parent) return baseInset;

    let maxInset = baseInset;
    const siblings = Array.from(parent.children).filter(
        ch => ch !== inputEl && ch.id !== 'acm-quickfill-btn' && isElementVisible(ch)
    );

    for (const sib of siblings) {
        const sr = getViewportRect(sib);
        // 判断该兄弟元素是否覆盖在输入框内部的右半侧（而不是摆在输入框外部右侧）
        const overlapsVertically = sr.bottom > inputViewportRect.top + 2 && sr.top < inputViewportRect.bottom - 2;
        const isInsideRightEdge = sr.left >= inputViewportRect.right - 64 && sr.right <= inputViewportRect.right + 4 && sr.width <= 48;
        if (overlapsVertically && isInsideRightEdge) {
            const neededInset = Math.ceil(inputViewportRect.right - sr.left) + 4;
            if (neededInset > maxInset) {
                maxInset = neededInset;
            }
        }
    }

    return Math.min(maxInset, Math.max(baseInset, Math.floor(inputViewportRect.width * 0.45)));
}

/**
 * 初始化全局悬浮小钥匙快速填写控制器
 */
export function initGlobalQuickFill({
    getConfigs,
    getSettings,
    onSettingsChange,
    resolveConfigSecret,
}) {
    let activeInput = null;
    let activeRole = null;
    let isPopoverOpen = false;
    let popoverPlacement = null; // 'below' | 'above'，展开期间保持方向稳定防上下跳动
    let filterKeyword = '';
    let blurTimer = null;
    let rafId = null;
    let floatingInteractionUntil = 0;

    const boundShadowRoots = new WeakSet();

    function markFloatingInteraction(durationMs = 450) {
        floatingInteractionUntil = Date.now() + durationMs;
        if (blurTimer) {
            clearTimeout(blurTimer);
            blurTimer = null;
        }
    }

    // 创建全局唯一的小钥匙悬浮按钮与方案下拉面板（使用内联 SVG 避免第三方弹窗重置 font-family 导致图标空白）
    const keyBtn = document.createElement('button');
    keyBtn.id = 'acm-quickfill-btn';
    keyBtn.type = 'button';
    keyBtn.title = '快速填入已保存的 API 方案';
    keyBtn.setAttribute('aria-label', '快速填入 API 方案');
    keyBtn.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="5.5"></circle><path d="m21 2-9.6 9.6"></path><path d="m15.5 7.5 3 3L22 7l-3-3"></path></svg>';
    keyBtn.style.display = 'none';

    const popover = document.createElement('div');
    popover.id = 'acm-quickfill-popover';
    popover.style.display = 'none';

    document.body.appendChild(keyBtn);
    document.body.appendChild(popover);

    function isEnabled() {
        const settings = getSettings();
        return settings?.quickFillEnabled !== false;
    }

    function isSingleOnly() {
        const settings = getSettings();
        return Boolean(settings?.quickFillSingleOnly);
    }

    function resolveTopHostContainer(targetEl) {
        // 若目标在 iframe 内，先找到主文档里包裹它的 iframe 节点，再看是否在顶层 <dialog open> 内
        let topAnchor = targetEl;
        let curWin = getElementWindow(targetEl);
        while (curWin && curWin !== window) {
            try {
                if (curWin.frameElement) {
                    topAnchor = curWin.frameElement;
                    curWin = curWin.parent;
                } else {
                    break;
                }
            } catch {
                break;
            }
        }

        const topDialog = topAnchor?.ownerDocument === document
            ? topAnchor.closest?.('dialog[open]')
            : null;
        const host = topDialog || document.body;

        // 仅当宿主容器真正变化时才移动节点；绝不在同宿主内反复 appendChild（否则会重置内部滚动条并打断点击导致闪烁）
        if (keyBtn.parentElement !== host) {
            host.appendChild(keyBtn);
            resetCachedPosition(keyBtn);
        }
        if (popover.parentElement !== host) {
            host.appendChild(popover);
            resetCachedPosition(popover);
        }
    }

    function extractConfigFillValues(config) {
        const source = normalizeSource(config?.source);
        const url = source === CHAT_COMPLETION_SOURCES.CUSTOM
            ? String((typeof config?.customUrl === 'string' ? config.customUrl : config?.url) || '').trim()
            : String(config?.reverseProxy || '').trim();
        const key = String(config?.key || '').trim();
        const model = String(config?.model || '').trim();
        return { source, url, key, model };
    }

    function hasBoundSecret(config) {
        const source = normalizeSource(config?.source);
        const secretIds = config?.secretIds && typeof config.secretIds === 'object' ? config.secretIds : null;
        if (secretIds && Object.values(secretIds).some(Boolean)) return true;
        return Boolean(source === CHAT_COMPLETION_SOURCES.CUSTOM && config?.secretId);
    }

    function positionFloatingElements({ force = false } = {}) {
        if (!activeInput || !isEnabled() || !isElementVisible(activeInput)) {
            hideAll();
            return;
        }

        resolveTopHostContainer(activeInput);

        if (force) {
            resetCachedPosition(keyBtn);
            resetCachedPosition(popover);
        }

        const rect = getViewportRect(activeInput);
        const vw = window.innerWidth || document.documentElement.clientWidth;
        const vh = window.innerHeight || document.documentElement.clientHeight;

        if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) {
            keyBtn.style.display = 'none';
            if (isPopoverOpen) closePopover();
            return;
        }

        keyBtn.style.display = 'inline-flex';
        const btnSize = 24;
        const insetRight = computeRightInsetAvoidOverlap(activeInput, rect);
        const btnLeft = Math.min(vw - btnSize - 4, Math.max(4, rect.right - btnSize - insetRight));
        const btnTop = rect.top + (rect.height - btnSize) / 2;
        applyFixedPositionWithCompensation(keyBtn, btnLeft, btnTop);

        if (isPopoverOpen) {
            popover.style.display = 'flex';
            const popWidth = Math.min(300, vw - 16);
            popover.style.width = `${popWidth}px`;

            const spaceBelow = Math.max(0, vh - rect.bottom - 10);
            const spaceAbove = Math.max(0, rect.top - 10);

            // 展开期间锁定上下方向，仅当当前方向空间严重不足且另一侧明显更宽裕时才切换
            if (!popoverPlacement) {
                popoverPlacement = (spaceBelow < 180 && spaceAbove > spaceBelow) ? 'above' : 'below';
            } else if (popoverPlacement === 'below' && spaceBelow < 120 && spaceAbove > spaceBelow + 60) {
                popoverPlacement = 'above';
            } else if (popoverPlacement === 'above' && spaceAbove < 120 && spaceBelow > spaceAbove + 60) {
                popoverPlacement = 'below';
            }

            const availHeight = popoverPlacement === 'above' ? spaceAbove : spaceBelow;
            const cappedPopoverMax = Math.max(150, Math.min(320, Math.floor(availHeight)));
            popover.style.setProperty('max-height', `${cappedPopoverMax}px`, 'important');

            const listEl = popover.querySelector('.acm-qf-list');
            if (listEl) {
                const headerH = popover.querySelector('.acm-qf-header')?.offsetHeight || 34;
                const searchH = popover.querySelector('.acm-qf-search-wrap')?.offsetHeight || 0;
                const listMax = Math.max(88, cappedPopoverMax - headerH - searchH - 4);
                listEl.style.setProperty('max-height', `${listMax}px`, 'important');
            }

            const popRect = popover.getBoundingClientRect();
            const popHeight = Math.min(popRect.height || cappedPopoverMax, cappedPopoverMax);

            let popLeft = rect.right - popWidth;
            if (popLeft < 8) popLeft = Math.max(8, rect.left);
            if (popLeft + popWidth > vw - 8) popLeft = vw - popWidth - 8;

            const popTop = popoverPlacement === 'above'
                ? Math.max(8, rect.top - popHeight - 5)
                : Math.min(Math.max(8, vh - popHeight - 8), rect.bottom + 5);

            applyFixedPositionWithCompensation(popover, popLeft, popTop);
        }
    }

    function scheduleReposition() {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
            rafId = null;
            positionFloatingElements();
        });
    }

    function buildPopoverListHtml(configs) {
        const kw = filterKeyword.trim().toLowerCase();

        const filtered = configs
            .map((config, index) => ({ config, index }))
            .filter(({ config }) => {
                if (!kw) return true;
                const hay = `${config.name || ''} ${config.group || ''} ${config.model || ''} ${config.url || ''} ${config.customUrl || ''}`.toLowerCase();
                return hay.includes(kw);
            });

        if (configs.length === 0) {
            return '<div class="acm-qf-empty">暂无已保存的 API 方案</div>';
        }
        if (filtered.length === 0) {
            return '<div class="acm-qf-empty">无匹配方案</div>';
        }

        const grouped = {};
        for (const item of filtered) {
            const g = item.config.group || '未分组';
            if (!grouped[g]) grouped[g] = [];
            grouped[g].push(item);
        }

        let listHtml = '';
        Object.keys(grouped).sort().forEach(groupName => {
            const items = grouped[groupName];
            listHtml += `<div class="acm-qf-group-title">${escapeHtml(groupName)} <span>(${items.length})</span></div>`;
            items.forEach(({ config, index }) => {
                const { source, url, key, model } = extractConfigFillValues(config);
                const sourceClass = source !== CHAT_COMPLETION_SOURCES.CUSTOM
                    ? ` acm-qf-item-${source}`
                    : '';
                const hasKey = Boolean(key) || hasBoundSecret(config);

                const badges = [
                    url ? '<span class="acm-qf-cap">URL</span>' : '',
                    hasKey ? '<span class="acm-qf-cap">Key</span>' : '',
                    model ? '<span class="acm-qf-cap">模型</span>' : '',
                ].filter(Boolean).join('');

                const subLine = model
                    ? escapeHtml(model)
                    : (url ? escapeHtml(url.replace(/^https?:\/\//i, '')) : '未设置模型');

                listHtml += `
                    <button type="button" class="acm-qf-item${sourceClass}" data-index="${index}">
                        <div class="acm-qf-item-top">
                            <span class="acm-qf-item-name" title="${escapeHtml(config.name)}">${escapeHtml(config.name)}</span>
                            <span class="acm-qf-item-caps">${badges}</span>
                        </div>
                        <div class="acm-qf-item-sub" title="${subLine}">${subLine}</div>
                    </button>
                `;
            });
        });

        return listHtml;
    }

    function renderPopoverContent({ listOnly = false } = {}) {
        const configs = Array.isArray(getConfigs()) ? getConfigs() : [];
        const listHtml = buildPopoverListHtml(configs);

        if (listOnly) {
            const existingList = popover.querySelector('.acm-qf-list');
            if (existingList) {
                existingList.innerHTML = listHtml;
                return;
            }
        }

        const singleOnly = isSingleOnly();
        const roleLabel = ROLE_LABELS[activeRole] || '当前框';
        const showSearch = configs.length >= 4 || Boolean(filterKeyword);

        popover.innerHTML = `
            <div class="acm-qf-header">
                <span class="acm-qf-title"><i class="fa-solid fa-key"></i> 快速填入</span>
                <button type="button" class="acm-qf-mode-btn ${singleOnly ? 'is-single' : 'is-linked'}" title="切换：整套联动填入相邻 URL/密钥/模型，或仅填当前${escapeHtml(roleLabel)}框">
                    ${singleOnly ? `仅填${escapeHtml(roleLabel)}` : '整套联动'}
                </button>
            </div>
            ${showSearch ? `
                <div class="acm-qf-search-wrap">
                    <input type="text" class="acm-qf-search" placeholder="筛选方案或模型..." value="${escapeHtml(filterKeyword)}">
                </div>
            ` : ''}
            <div class="acm-qf-list">${listHtml}</div>
        `;
    }

    function openPopover() {
        if (!activeInput) return;
        markFloatingInteraction();
        filterKeyword = '';
        popoverPlacement = null;
        isPopoverOpen = true;
        keyBtn.classList.add('is-open');
        renderPopoverContent();
        popover.style.display = 'flex';
        positionFloatingElements({ force: true });
    }

    function closePopover() {
        isPopoverOpen = false;
        popoverPlacement = null;
        filterKeyword = '';
        keyBtn.classList.remove('is-open');
        popover.style.display = 'none';
        resetCachedPosition(popover);
    }

    function hideAll() {
        closePopover();
        keyBtn.style.display = 'none';
        resetCachedPosition(keyBtn);
        activeInput = null;
        activeRole = null;
    }

    async function applyQuickFillConfig(config) {
        if (!config || !activeInput || !activeInput.isConnected) {
            hideAll();
            return;
        }

        const targetEl = activeInput;
        const targetRole = activeRole || detectFieldRole(targetEl) || FIELD_ROLES.URL;
        const singleOnly = isSingleOnly();

        let { url, key, model } = extractConfigFillValues(config);
        let secretBlocked = false;

        if (!key && hasBoundSecret(config) && typeof resolveConfigSecret === 'function') {
            try {
                const resolved = await resolveConfigSecret(config);
                if (resolved) {
                    key = resolved;
                } else {
                    secretBlocked = true;
                }
            } catch {
                secretBlocked = true;
            }
        }

        const valuesByRole = {
            [FIELD_ROLES.URL]: url,
            [FIELD_ROLES.KEY]: key,
            [FIELD_ROLES.MODEL]: model,
        };

        const filledLabels = [];

        if (singleOnly) {
            const val = valuesByRole[targetRole];
            if (!val) {
                if (targetRole === FIELD_ROLES.KEY && secretBlocked) {
                    toastr.warning('该方案的密钥受酒馆保护无法导出明文，请在方案中补填明文密钥后再跨插件填入', 'API配置管理器');
                } else {
                    toastr.warning(`方案「${config.name}」未设置${ROLE_LABELS[targetRole] || '该项'}，未覆盖当前输入框`, 'API配置管理器');
                }
                closePopover();
                return;
            }
            if (setNativeFieldValue(targetEl, val)) {
                filledLabels.push(ROLE_LABELS[targetRole]);
            }
        } else {
            const fields = findSiblingApiFields(targetEl, targetRole);
            for (const role of [FIELD_ROLES.URL, FIELD_ROLES.KEY, FIELD_ROLES.MODEL]) {
                const fieldEl = fields[role];
                const val = valuesByRole[role];
                if (fieldEl && val) {
                    if (setNativeFieldValue(fieldEl, val)) {
                        filledLabels.push(ROLE_LABELS[role]);
                    }
                }
            }

            if (filledLabels.length === 0) {
                if (secretBlocked) {
                    toastr.warning('该方案的密钥受酒馆保护无法读取明文，且无其他可填字段', 'API配置管理器');
                } else {
                    toastr.warning(`方案「${config.name}」暂无可填入当前区域的匹配字段`, 'API配置管理器');
                }
                closePopover();
                return;
            }
        }

        closePopover();

        if (secretBlocked && !filledLabels.includes(ROLE_LABELS[FIELD_ROLES.KEY])) {
            toastr.info(`已填入「${config.name}」(${filledLabels.join(' + ')})；密钥受酒馆保护未导出明文`, 'API配置管理器');
        } else {
            toastr.success(`已填入「${config.name}」(${filledLabels.join(' + ')})`, 'API配置管理器');
        }
    }

    function activateForInput(el) {
        if (!isEnabled()) return;
        const role = detectFieldRole(el, { allowSelect: false });
        if (!role || !isElementVisible(el)) return;

        if (blurTimer) {
            clearTimeout(blurTimer);
            blurTimer = null;
        }

        const changedInput = activeInput !== el;
        // 若用户正在点击或滑动下拉面板，避免弹窗的焦点陷阱把面板强行关掉
        if (changedInput && isPopoverOpen && Date.now() < floatingInteractionUntil) {
            return;
        }

        activeInput = el;
        activeRole = role;

        if (changedInput) {
            resetCachedPosition(keyBtn);
            if (isPopoverOpen) {
                closePopover();
            }
        }

        positionFloatingElements({ force: changedInput });
    }

    function extractRealEventTarget(e) {
        if (typeof e.composedPath === 'function') {
            const path = e.composedPath();
            if (path && path.length > 0 && isElementNode(path[0])) {
                return path[0];
            }
        }
        return isElementNode(e.target) ? e.target : null;
    }

    function handleFocusIn(e) {
        const target = extractRealEventTarget(e);
        if (!target) return;
        if (target === keyBtn || keyBtn.contains(target) || popover.contains(target)) return;

        // 若目标位于 Open ShadowRoot 内，顺带监听该 ShadowRoot 内部滚动
        const root = target.getRootNode?.();
        if (root && root.host && !boundShadowRoots.has(root)) {
            boundShadowRoots.add(root);
            root.addEventListener('scroll', handleViewportChange, true);
        }

        const role = detectFieldRole(target, { allowSelect: false });
        if (role) {
            activateForInput(target);
        } else if (!isPopoverOpen && Date.now() >= floatingInteractionUntil) {
            hideAll();
        }
    }

    function handleClick(e) {
        const target = extractRealEventTarget(e);
        if (!target) return;
        if (target === keyBtn || keyBtn.contains(target) || popover.contains(target)) return;

        const role = detectFieldRole(target, { allowSelect: false });
        if (role) {
            activateForInput(target);
        }
    }

    function handleFocusOut() {
        if (blurTimer) clearTimeout(blurTimer);
        blurTimer = setTimeout(() => {
            if (isPopoverOpen || Date.now() < floatingInteractionUntil) {
                return;
            }
            const focused = getDeepActiveElement(document);
            if (
                focused &&
                (focused === activeInput || keyBtn.contains(focused) || popover.contains(focused))
            ) {
                return;
            }
            hideAll();
        }, 200);
    }

    function handlePointerDownOutside(e) {
        if (!activeInput && !isPopoverOpen) return;
        const target = extractRealEventTarget(e);
        if (!target) return;

        // 若点击在某个同源 iframe 容器上，顺带确保该 iframe 内部已挂载监听
        if (target.tagName.toUpperCase() === 'IFRAME') {
            tryBindIframe(target);
            return;
        }

        if (
            target === keyBtn ||
            keyBtn.contains(target) ||
            popover.contains(target) ||
            target === activeInput ||
            activeInput?.contains?.(target)
        ) {
            return;
        }
        hideAll();
    }

    function handleKeyDown(e) {
        if (e.key === 'Escape' && isPopoverOpen) {
            e.stopPropagation();
            closePopover();
        }
    }

    function handleViewportChange(e) {
        if (!activeInput) return;
        const t = e?.target;
        // 关键：下拉列表自身滚动绝不触发重定位，避免滚动中断或重排闪烁
        if (t && (t === popover || popover.contains(t) || t === keyBtn || keyBtn.contains(t))) {
            return;
        }
        scheduleReposition();
    }

    /**
     * 为主文档或任意同源 iframe 的 contentDocument 绑定事件穿透监听
     * 注：全部使用稳定函数引用，addEventListener 原生幂等去重；即便第三方脚本通过 document.open() 清空过同源 iframe 监听器也能自动重绑
     */
    function bindDocumentEvents(doc) {
        if (!doc) return;

        doc.addEventListener('focusin', handleFocusIn, true);
        doc.addEventListener('click', handleClick, true);
        doc.addEventListener('focusout', handleFocusOut, true);
        doc.addEventListener('pointerdown', handlePointerDownOutside, true);
        doc.addEventListener('keydown', handleKeyDown, true);
        doc.addEventListener('scroll', handleViewportChange, true);

        const win = doc.defaultView;
        if (win) {
            win.addEventListener('resize', handleViewportChange);
        }

        // 递归扫描该文档下已有的子 iframe
        scanAndBindIframes(doc);
    }

    function tryBindIframe(iframeEl) {
        if (!isElementNode(iframeEl) || iframeEl.tagName.toUpperCase() !== 'IFRAME') return;

        if (!iframeEl.__acmQuickFillLoadBound) {
            iframeEl.__acmQuickFillLoadBound = true;
            iframeEl.addEventListener('load', () => {
                try {
                    if (iframeEl.contentDocument) {
                        bindDocumentEvents(iframeEl.contentDocument);
                    }
                } catch {
                    // 跨域 iframe 忽略
                }
            });
        }

        try {
            if (iframeEl.contentDocument) {
                bindDocumentEvents(iframeEl.contentDocument);
            }
        } catch {
            // 跨域 iframe 忽略
        }
    }

    function scanAndBindIframes(rootNode = document) {
        let iframes = [];
        try {
            iframes = Array.from(rootNode.querySelectorAll?.('iframe') || []);
        } catch {
            return;
        }
        for (const frame of iframes) {
            tryBindIframe(frame);
        }
    }

    // 绑定主文档并监听后续由酒馆助手/扩展动态创建的同源 iframe
    bindDocumentEvents(document);

    if (typeof MutationObserver !== 'undefined') {
        const iframeObserver = new MutationObserver((mutations) => {
            for (const m of mutations) {
                for (const node of m.addedNodes) {
                    if (!isElementNode(node)) continue;
                    if (node.tagName.toUpperCase() === 'IFRAME') {
                        tryBindIframe(node);
                    } else if (node.querySelectorAll) {
                        const nestedFrames = node.querySelectorAll('iframe');
                        for (const nf of nestedFrames) {
                            tryBindIframe(nf);
                        }
                    }
                    if (node.shadowRoot) {
                        scanAndBindIframes(node.shadowRoot);
                    }
                }
            }
        });
        iframeObserver.observe(document.documentElement, {
            childList: true,
            subtree: true,
        });
    }

    // 鼠标移入或触屏点击切入同源 iframe（含 document.open/write 动态面板）时即时穿透并激活当前焦点框
    document.addEventListener('mouseover', (e) => {
        const t = extractRealEventTarget(e);
        if (t && t.tagName.toUpperCase() === 'IFRAME') {
            tryBindIframe(t);
        }
    }, true);

    window.addEventListener('blur', () => {
        if (isPopoverOpen || Date.now() < floatingInteractionUntil) return;
        setTimeout(() => {
            if (isPopoverOpen || Date.now() < floatingInteractionUntil) return;
            let curActive = document.activeElement;
            let enteredIframe = false;
            while (curActive) {
                if (curActive.shadowRoot?.activeElement) {
                    curActive = curActive.shadowRoot.activeElement;
                    continue;
                }
                if (curActive.tagName?.toUpperCase() === 'IFRAME') {
                    enteredIframe = true;
                    tryBindIframe(curActive);
                    try {
                        const innerDoc = curActive.contentDocument;
                        if (innerDoc?.activeElement) {
                            curActive = innerDoc.activeElement;
                            continue;
                        }
                    } catch {
                        break;
                    }
                }
                break;
            }
            if (enteredIframe && isElementNode(curActive) && curActive !== activeInput && detectFieldRole(curActive, { allowSelect: false })) {
                activateForInput(curActive);
            }
        }, 40);
    });

    // 小钥匙按钮交互：标记交互窗口防止 blurTimer 误隐藏；仅桌面鼠标阻止默认焦点转移
    keyBtn.addEventListener('pointerdown', (e) => {
        markFloatingInteraction(500);
        e.stopPropagation();
        if (e.pointerType === 'mouse') {
            e.preventDefault();
        }
    });

    keyBtn.addEventListener('click', (e) => {
        markFloatingInteraction(400);
        e.preventDefault();
        e.stopPropagation();
        if (!activeInput) return;
        if (isPopoverOpen) {
            closePopover();
        } else {
            openPopover();
        }
    });

    // 下拉面板内部事件隔离：不调用 preventDefault，保证滚轮/滚动条拖动/触屏滑动与点击 100% 原生可用
    popover.addEventListener('pointerdown', (e) => {
        markFloatingInteraction(600);
        e.stopPropagation();
    });

    popover.addEventListener('wheel', (e) => {
        // 阻止第三方弹窗挂载在 document/body 的滚动锁定拦截面板滚轮
        e.stopPropagation();
    }, { passive: true });

    popover.addEventListener('touchmove', (e) => {
        // 阻止第三方弹窗触摸滚动锁定拦截移动端列表滑动
        e.stopPropagation();
    }, { passive: true });

    popover.addEventListener('input', (e) => {
        const target = e.target;
        if (isElementNode(target) && target.classList.contains('acm-qf-search')) {
            filterKeyword = target.value;
            renderPopoverContent({ listOnly: true });
        }
    });

    popover.addEventListener('click', async (e) => {
        const target = e.target;
        if (!isElementNode(target)) return;

        const modeBtn = target.closest('.acm-qf-mode-btn');
        if (modeBtn) {
            markFloatingInteraction(400);
            e.preventDefault();
            e.stopPropagation();
            const settings = getSettings();
            if (settings) {
                settings.quickFillSingleOnly = !settings.quickFillSingleOnly;
                if (typeof onSettingsChange === 'function') onSettingsChange();
            }
            renderPopoverContent();
            positionFloatingElements({ force: true });
            return;
        }

        const itemBtn = target.closest('.acm-qf-item');
        if (itemBtn) {
            markFloatingInteraction(400);
            e.preventDefault();
            e.stopPropagation();
            const idx = Number(itemBtn.getAttribute('data-index'));
            const configs = getConfigs();
            if (Array.isArray(configs) && configs[idx]) {
                await applyQuickFillConfig(configs[idx]);
            }
        }
    });

    return {
        refresh() {
            if (isPopoverOpen) {
                renderPopoverContent();
                positionFloatingElements({ force: true });
            }
        },
        setEnabled(enabled) {
            if (!enabled) {
                hideAll();
            }
        },
    };
}
