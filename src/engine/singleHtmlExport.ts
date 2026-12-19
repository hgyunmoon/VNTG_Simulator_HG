import { GlobalFilters, MenuId, SimulatorDatabase } from '../types/domain';
import { downloadTextFile } from './csvUtils';

export const EMBEDDED_STATE_SCRIPT_ID = 'vntg-embedded-state';

export interface EmbeddedSimulatorPayload {
  exportId: string;
  exportedAt: string;
  app: string;
  db: SimulatorDatabase;
  filters: GlobalFilters;
  activeMenu: MenuId;
}

export function readEmbeddedSimulatorState(): EmbeddedSimulatorPayload | null {
  if (typeof document === 'undefined') return null;
  try {
    const el = document.getElementById(EMBEDDED_STATE_SCRIPT_ID);
    const raw = el?.textContent?.trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as EmbeddedSimulatorPayload;
    if (
      !parsed ||
      !parsed.db ||
      !Array.isArray(parsed.db.companies) ||
      !Array.isArray(parsed.db.systems) ||
      !Array.isArray(parsed.db.scenarios)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function serializeEmbeddedJson(payload: EmbeddedSimulatorPayload): string {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function isSelfContainedSingleHtmlDocument(): boolean {
  if (typeof document === 'undefined') return false;
  const externalScripts = document.querySelectorAll('script[src]');
  const externalStyles = document.querySelectorAll('link[rel="stylesheet"][href]');
  if (externalScripts.length > 0 || externalStyles.length > 0) {
    return false;
  }
  const inlineModuleScripts = Array.from(document.querySelectorAll('script[type="module"]')).filter(
    (s) => Boolean(s.textContent && s.textContent.trim().length > 0)
  );
  return inlineModuleScripts.length > 0;
}

function buildHtmlFromSelfContainedDocument(payload: EmbeddedSimulatorPayload): string {
  const clone = document.documentElement.cloneNode(true) as HTMLElement;
  const rootEl = clone.querySelector('#root');
  if (rootEl) {
    rootEl.innerHTML = '';
  }

  const prevStateScript = clone.querySelector(`#${EMBEDDED_STATE_SCRIPT_ID}`);
  if (prevStateScript) {
    prevStateScript.remove();
  }

  const stateScript = document.createElement('script');
  stateScript.id = EMBEDDED_STATE_SCRIPT_ID;
  stateScript.type = 'application/json';
  stateScript.textContent = serializeEmbeddedJson(payload);

  const cloneBody = clone.querySelector('body') || clone;
  cloneBody.appendChild(stateScript);

  return `<!doctype html>\n${clone.outerHTML}`;
}

function injectStateIntoTemplateHtml(templateHtml: string, payload: EmbeddedSimulatorPayload): string {
  const statePattern = new RegExp(
    `<script[^>]*id=["']${EMBEDDED_STATE_SCRIPT_ID}["'][^>]*>[\\s\\S]*?<\\/script>`,
    'gi'
  );
  const cleanedHtml = templateHtml.replace(statePattern, '');
  const closingBodyTag = '</' + 'body>';
  const closingScriptTag = '</' + 'script>';
  const insertPos = cleanedHtml.toLowerCase().lastIndexOf(closingBodyTag);

  const stateTag =
    `<script id="${EMBEDDED_STATE_SCRIPT_ID}" type="application/json">` +
    `${serializeEmbeddedJson(payload)}${closingScriptTag}\n`;

  if (insertPos === -1) {
    return `${cleanedHtml}\n${stateTag}`;
  }
  return cleanedHtml.slice(0, insertPos) + stateTag + cleanedHtml.slice(insertPos);
}

function buildExportFilename(now: Date): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `VNTG_SM_Simulator_${yyyy}${mm}${dd}_${hh}${min}.html`;
}

export async function exportStandaloneSimulatorHtml(params: {
  db: SimulatorDatabase;
  filters: GlobalFilters;
  activeMenu: MenuId;
}): Promise<string> {
  const now = new Date();
  const payload: EmbeddedSimulatorPayload = {
    exportId: `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    exportedAt: now.toISOString(),
    app: 'VNTG SM Costing & Pricing Simulator',
    db: params.db,
    filters: params.filters,
    activeMenu: params.activeMenu,
  };

  let htmlContent: string;
  if (isSelfContainedSingleHtmlDocument()) {
    htmlContent = buildHtmlFromSelfContainedDocument(payload);
  } else {
    const response = await fetch('/api/single-html-template', { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(`단일 HTML 템플릿 생성 실패 (${response.status})`);
    }
    const templateHtml = await response.text();
    if (!templateHtml.includes('<div id="root">')) {
      throw new Error('유효한 단일 HTML 빌드 템플릿이 아닙니다.');
    }
    htmlContent = injectStateIntoTemplateHtml(templateHtml, payload);
  }

  const filename = buildExportFilename(now);
  downloadTextFile(filename, htmlContent, 'text/html;charset=utf-8;');
  return filename;
}
