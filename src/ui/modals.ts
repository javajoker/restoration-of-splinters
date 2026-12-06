import type { GameConfig, TableMaterialId } from '../config/gameConfig';
import { DEFAULT_GAME_CONFIG } from '../config/gameConfig';
import { TABLE_PRESET_LIST } from '../config/tables';
import type { VictoryPayload } from '../core/gameplay/levelController';
import { processUgcImageFile, type ProcessedUgcImage } from '../ugc/imageProcessor';

/**
 * Safari 兼容：当浏览器尚不支持原生 dialog.closedBy 时，按 Modern Web Guidance 补齐点击外部轻关
 */
export function enableDialogLightDismiss(dialog: HTMLDialogElement): void {
  dialog.setAttribute('closedby', 'any');
  if ('closedBy' in HTMLDialogElement.prototype) return;

  const outside = (e: PointerEvent) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (e) => {
    pressedOutside = outside(e);
  });
  dialog.addEventListener('pointerup', (e) => {
    if (pressedOutside && outside(e)) {
      dialog.close('dismiss');
    }
  });
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}分${String(rem).padStart(2, '0')}秒` : `${rem}秒`;
}

export interface SettingsDialogCallbacks {
  onConfigChange: (patch: Partial<GameConfig>) => void;
  onResetDefaults: () => GameConfig;
  onRestartLevel: () => void;
  onSaveAndExitHome: () => void;
}

export class SettingsModal {
  readonly el: HTMLDialogElement;
  private bodyEl: HTMLDivElement;
  private footerEl: HTMLDivElement;
  private cb: SettingsDialogCallbacks;

  constructor(cb: SettingsDialogCallbacks) {
    this.cb = cb;
    this.el = document.createElement('dialog');
    this.el.className = 'app-dialog';
    this.el.setAttribute('aria-labelledby', 'settings-dialog-title');
    enableDialogLightDismiss(this.el);

    this.el.innerHTML = `
      <div class="dialog-header">
        <h1 id="settings-dialog-title" class="dialog-title">案台设置与调优</h1>
        <button type="button" class="icon-btn" data-close aria-label="关闭">✕</button>
      </div>
      <div class="dialog-body"></div>
      <div class="dialog-footer"></div>
    `;
    this.bodyEl = this.el.querySelector('.dialog-body')!;
    this.footerEl = this.el.querySelector('.dialog-footer')!;
    this.el.querySelector('[data-close]')!.addEventListener('click', () => this.el.close());
  }

  open(config: GameConfig, inGame: boolean): void {
    this.render(config, inGame);
    if (!this.el.open) this.el.showModal();
  }

  close(): void {
    if (this.el.open) this.el.close();
  }

  private render(cfg: GameConfig, inGame: boolean): void {
    const tableChips = TABLE_PRESET_LIST.map(
      (t) =>
        `<button type="button" class="chip-btn ${cfg.table_material === t.id ? 'active' : ''}" data-table="${t.id}">${t.shortName}</button>`
    ).join('');

    this.bodyEl.innerHTML = `
      <div class="setting-row">
        <div>
          <div>ASMR 拟真音效</div>
          <div class="setting-desc">瓷器脆裂、玉石吸附与古筝通关音</div>
        </div>
        <input type="checkbox" data-bool="sound_enabled" ${cfg.sound_enabled ? 'checked' : ''} />
      </div>

      <div class="setting-row">
        <div>
          <div>触感震动反馈</div>
          <div class="setting-desc">Android 原生短震 · iOS 视听拟真降级</div>
        </div>
        <input type="checkbox" data-bool="haptic_enabled" ${cfg.haptic_enabled ? 'checked' : ''} />
      </div>

      <div class="setting-row">
        <div>
          <div>拼合过程显示金缮金线</div>
          <div class="setting-desc">默认关闭；修补完成后将还原为无裂纹的完整原图</div>
        </div>
        <input type="checkbox" data-bool="kintsugi_effect" ${cfg.kintsugi_effect ? 'checked' : ''} />
      </div>

      <div class="setting-row">
        <div>
          <div>下一关随机抽取（默认开启）</div>
          <div class="setting-desc">开启后在离线索引包的未通关关卡中随机；关闭则按关号顺序前往下一个未通关关卡</div>
        </div>
        <input type="checkbox" data-bool="random_next_level" ${cfg.random_next_level ? 'checked' : ''} />
      </div>

      <div class="setting-row">
        <div>
          <div>碎片旋转模式（进阶挑战）</div>
          <div class="setting-desc">默认关闭；开启后碎片带 45° 偏角，轻点顺时针旋转</div>
        </div>
        <input type="checkbox" data-bool="allow_rotation" ${cfg.allow_rotation ? 'checked' : ''} />
      </div>

      <div>
        <div style="font-size:13px;margin-bottom:8px;">案台材质热切换</div>
        <div class="chip-group">${tableChips}</div>
      </div>

      <div class="setting-row">
        <div>画质与帧率档位</div>
        <div class="chip-group" style="max-width:170px;">
          <button type="button" class="chip-btn ${cfg.quality_mode === 'high' ? 'active' : ''}" data-quality="high">臻清</button>
          <button type="button" class="chip-btn ${cfg.quality_mode === 'balanced' ? 'active' : ''}" data-quality="balanced">节能</button>
        </div>
      </div>

      <details class="tuning-details">
        <summary>策划核心参数与冷却 CD 调优</summary>
        <div class="tuning-list">
          ${this.rangeHtml('halo_expand_range', '感应虚线框宽度 (px)', cfg.halo_expand_range, 5, 40, 1)}
          ${this.rangeHtml('snap_overlap_threshold', '吸附贴合重合阈值', cfg.snap_overlap_threshold, 0.4, 0.9, 0.05)}
          ${this.rangeHtml('hint_cooldown_seconds', '金石观微提示 CD (秒)', cfg.hint_cooldown_seconds, 0, 180, 5)}
          ${this.rangeHtml('tidy_cooldown_seconds', '重整桌面冷却 CD (秒)', cfg.tidy_cooldown_seconds, 0, 30, 1)}
          ${this.rangeHtml('shatter_bounciness', '破碎飞溅动能系数', cfg.shatter_bounciness, 0.1, 1.0, 0.05)}
          ${this.rangeHtml('long_press_duration', '长按选中判定时长 (ms)', cfg.long_press_duration, 50, 500, 10)}
          ${this.rangeHtml('lerp_snap_duration', '吸附归位动画时长 (ms)', cfg.lerp_snap_duration, 60, 300, 10)}
          <div style="display:flex;justify-content:flex-end;margin-top:4px;">
            <button type="button" class="chip-btn" style="flex:0 0 auto;" data-reset-cfg>恢复默认参数</button>
          </div>
        </div>
      </details>
    `;

    this.bodyEl.querySelectorAll<HTMLInputElement>('input[data-bool]').forEach((input) => {
      input.addEventListener('change', () => {
        const key = input.dataset.bool as keyof GameConfig;
        this.cb.onConfigChange({ [key]: input.checked } as Partial<GameConfig>);
      });
    });

    this.bodyEl.querySelectorAll<HTMLButtonElement>('button[data-table]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mat = btn.dataset.table as TableMaterialId;
        this.cb.onConfigChange({ table_material: mat });
        this.bodyEl.querySelectorAll('button[data-table]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    this.bodyEl.querySelectorAll<HTMLButtonElement>('button[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.quality as GameConfig['quality_mode'];
        this.cb.onConfigChange({ quality_mode: q });
        this.bodyEl.querySelectorAll('button[data-quality]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    this.bodyEl.querySelectorAll<HTMLInputElement>('input[data-range]').forEach((slider) => {
      slider.addEventListener('input', () => {
        const key = slider.dataset.range as keyof GameConfig;
        const val = Number(slider.value);
        const out = slider.parentElement?.querySelector<HTMLElement>('[data-range-val]');
        if (out) out.textContent = String(val);
        this.cb.onConfigChange({ [key]: val } as Partial<GameConfig>);
      });
    });

    this.bodyEl.querySelector('[data-reset-cfg]')?.addEventListener('click', () => {
      const resetCfg = this.cb.onResetDefaults();
      this.render(resetCfg, inGame);
    });

    if (inGame) {
      this.footerEl.innerHTML = `
        <button type="button" class="btn" data-restart>重新摔碎</button>
        <button type="button" class="btn btn-gold" data-exit>保存并返回</button>
      `;
      this.footerEl.querySelector('[data-restart]')!.addEventListener('click', () => {
        this.close();
        this.cb.onRestartLevel();
      });
      this.footerEl.querySelector('[data-exit]')!.addEventListener('click', () => {
        this.close();
        this.cb.onSaveAndExitHome();
      });
    } else {
      this.footerEl.innerHTML = `<button type="button" class="btn btn-gold" data-done autofocus>完成</button>`;
      this.footerEl.querySelector('[data-done]')!.addEventListener('click', () => this.close());
    }
  }

  private rangeHtml(
    key: keyof GameConfig,
    label: string,
    val: number,
    min: number,
    max: number,
    step: number
  ): string {
    return `
      <div class="range-item">
        <label>
          <span>${label}</span>
          <strong style="color:var(--gold-bright);" data-range-val>${val}</strong>
        </label>
        <input type="range" data-range="${key}" min="${min}" max="${max}" step="${step}" value="${val}" />
      </div>
    `;
  }
}

export interface SettlementCallbacks {
  onNextLevel: () => void;
  onOpenGallery: () => void;
  onSharePoster: () => void;
  onReplay: () => void;
}

export class SettlementModal {
  readonly el: HTMLDialogElement;
  private bodyEl: HTMLDivElement;
  private footerEl: HTMLDivElement;
  private cb: SettlementCallbacks;

  constructor(cb: SettlementCallbacks) {
    this.cb = cb;
    this.el = document.createElement('dialog');
    this.el.className = 'app-dialog';
    this.el.setAttribute('aria-labelledby', 'settlement-dialog-title');

    this.el.innerHTML = `
      <div class="dialog-header">
        <h1 id="settlement-dialog-title" class="dialog-title">金缮既成 · 破镜重圆</h1>
      </div>
      <div class="dialog-body"></div>
      <div class="dialog-footer" style="flex-wrap:wrap;"></div>
    `;
    this.bodyEl = this.el.querySelector('.dialog-body')!;
    this.footerEl = this.el.querySelector('.dialog-footer')!;
  }

  open(payload: VictoryPayload, hasNextLevel: boolean): void {
    const starsStr = '★'.repeat(payload.stars) + '☆'.repeat(3 - payload.stars);
    this.bodyEl.innerHTML = `
      <div class="settlement-stars" aria-label="${payload.stars}星评价">${starsStr}</div>
      <div style="text-align:center;">
        <div style="font-family:var(--font-serif);font-size:20px;color:var(--text-main);">${payload.level.name}</div>
        <div style="font-size:12px;color:var(--gold-main);margin-top:4px;">${payload.level.era}</div>
        <p style="font-size:12px;color:var(--text-sub);line-height:1.65;margin:10px 0 0;">${payload.level.description}</p>
      </div>
      <div class="settlement-stats">
        <div class="stat-box">
          <div class="stat-val">${formatSec(payload.elapsedSec)}</div>
          <div class="stat-label">修复耗时</div>
        </div>
        <div class="stat-box">
          <div class="stat-val">${payload.moveCount}</div>
          <div class="stat-label">交互步数</div>
        </div>
        <div class="stat-box">
          <div class="stat-val">${payload.level.fragmentCount} 片</div>
          <div class="stat-label">碎境规模</div>
        </div>
      </div>
    `;

    this.footerEl.innerHTML = `
      <button type="button" class="btn" data-share>分享长图</button>
      <button type="button" class="btn" data-gallery>珍宝阁</button>
      ${
        hasNextLevel
          ? `<button type="button" class="btn btn-gold" style="flex-basis:100%;" data-next autofocus>修复下一件珍品</button>`
          : `<button type="button" class="btn btn-gold" style="flex-basis:100%;" data-replay autofocus>重温摔碎</button>`
      }
    `;

    this.footerEl.querySelector('[data-share]')!.addEventListener('click', () => this.cb.onSharePoster());
    this.footerEl.querySelector('[data-gallery]')!.addEventListener('click', () => {
      this.close();
      this.cb.onOpenGallery();
    });
    this.footerEl.querySelector('[data-next]')?.addEventListener('click', () => {
      this.close();
      this.cb.onNextLevel();
    });
    this.footerEl.querySelector('[data-replay]')?.addEventListener('click', () => {
      this.close();
      this.cb.onReplay();
    });

    if (!this.el.open) this.el.showModal();
  }

  close(): void {
    if (this.el.open) this.el.close();
  }
}

export interface UgcCreatePayload {
  name: string;
  fragmentCount: 12 | 24 | 48;
  allowRotation: boolean;
  tableMaterial: TableMaterialId;
  processed: ProcessedUgcImage;
}

export class UgcCreateModal {
  readonly el: HTMLDialogElement;
  private processed: ProcessedUgcImage | null = null;
  private previewUrl: string | null = null;
  private fragmentCount: 12 | 24 | 48 = 12;
  private tableMaterial: TableMaterialId = 'rosewood';
  private allowRotation = false;
  private onCreate: (payload: UgcCreatePayload) => void;

  constructor(onCreate: (payload: UgcCreatePayload) => void) {
    this.onCreate = onCreate;
    this.el = document.createElement('dialog');
    this.el.className = 'app-dialog';
    this.el.setAttribute('aria-labelledby', 'ugc-dialog-title');
    enableDialogLightDismiss(this.el);

    this.el.innerHTML = `
      <div class="dialog-header">
        <h1 id="ugc-dialog-title" class="dialog-title">私家印记 · 自定义摔碎</h1>
        <button type="button" class="icon-btn" data-close aria-label="关闭">✕</button>
      </div>
      <div class="dialog-body">
        <label class="ugc-dropzone" data-dropzone>
          <input type="file" accept="image/*" style="display:none;" data-file />
          <div data-preview-placeholder>
            <div style="font-size:26px;color:var(--gold-main);">🖼</div>
            <div style="font-size:13px;color:var(--text-main);margin-top:4px;">点击从相册选取照片或艺术图</div>
            <div style="font-size:11px;color:var(--text-sub);margin-top:2px;">自动安全压缩至 1920×1080 内 · 支持透明 PNG 异形器物</div>
          </div>
          <img data-preview-img style="display:none;" alt="自选图片预览" />
        </label>

        <div>
          <div style="font-size:12px;color:var(--text-sub);margin-bottom:6px;">作品题名</div>
          <input type="text" class="text-input" maxlength="16" placeholder="例如：江南春影 / 我的藏品" data-name />
        </div>

        <div>
          <div style="font-size:12px;color:var(--text-sub);margin-bottom:6px;">破碎片数粒度</div>
          <div class="chip-group" data-count-group>
            <button type="button" class="chip-btn active" data-count="12">入门 12片</button>
            <button type="button" class="chip-btn" data-count="24">进阶 24片</button>
            <button type="button" class="chip-btn" data-count="48">大师 48片</button>
          </div>
        </div>

        <div>
          <div style="font-size:12px;color:var(--text-sub);margin-bottom:6px;">选择修复案台</div>
          <div class="chip-group" data-table-group>
            ${TABLE_PRESET_LIST.map((t) => `<button type="button" class="chip-btn" data-ugc-table="${t.id}">${t.shortName}</button>`).join('')}
          </div>
        </div>

        <div class="setting-row">
          <div>
            <div>开启碎片旋转挑战</div>
            <div class="setting-desc">默认不旋转，开启后轻点顺时针旋转 45°</div>
          </div>
          <input type="checkbox" data-ugc-rot />
        </div>
        <div data-ugc-error style="font-size:12px;color:#f08878;min-height:16px;"></div>
      </div>
      <div class="dialog-footer">
        <button type="button" class="btn" data-cancel>取消</button>
        <button type="button" class="btn btn-vermilion" data-start disabled>一键摔碎</button>
      </div>
    `;

    this.bindEvents();
  }

  private bindEvents(): void {
    const fileInput = this.el.querySelector<HTMLInputElement>('[data-file]')!;
    const placeholder = this.el.querySelector<HTMLElement>('[data-preview-placeholder]')!;
    const previewImg = this.el.querySelector<HTMLImageElement>('[data-preview-img]')!;
    const nameInput = this.el.querySelector<HTMLInputElement>('[data-name]')!;
    const startBtn = this.el.querySelector<HTMLButtonElement>('[data-start]')!;
    const errEl = this.el.querySelector<HTMLElement>('[data-ugc-error]')!;
    const rotInput = this.el.querySelector<HTMLInputElement>('[data-ugc-rot]')!;

    this.el.querySelector('[data-close]')!.addEventListener('click', () => this.close());
    this.el.querySelector('[data-cancel]')!.addEventListener('click', () => this.close());

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      errEl.textContent = '正在处理图像...';
      startBtn.disabled = true;
      try {
        const processed = await processUgcImageFile(file);
        this.processed = processed;
        if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
        this.previewUrl = URL.createObjectURL(processed.thumbBlob);
        previewImg.src = this.previewUrl;
        previewImg.style.display = 'block';
        placeholder.style.display = 'none';
        if (!nameInput.value.trim()) {
          nameInput.value = file.name.replace(/\.[^.]+$/, '').slice(0, 14) || '私家藏品';
        }
        errEl.textContent = `已就绪（${processed.width} × ${processed.height}）`;
        startBtn.disabled = false;
      } catch (err) {
        errEl.textContent = err instanceof Error ? err.message : '图片处理失败';
        this.processed = null;
      }
    });

    this.el.querySelectorAll<HTMLButtonElement>('[data-count]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.fragmentCount = Number(btn.dataset.count) as 12 | 24 | 48;
        this.el.querySelectorAll('[data-count]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    this.el.querySelectorAll<HTMLButtonElement>('[data-ugc-table]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.tableMaterial = btn.dataset.ugcTable as TableMaterialId;
        this.el.querySelectorAll('[data-ugc-table]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    rotInput.addEventListener('change', () => {
      this.allowRotation = rotInput.checked;
    });

    startBtn.addEventListener('click', () => {
      if (!this.processed) return;
      const title = nameInput.value.trim() || '私家藏品';
      const payload: UgcCreatePayload = {
        name: title,
        fragmentCount: this.fragmentCount,
        allowRotation: this.allowRotation,
        tableMaterial: this.tableMaterial,
        processed: this.processed,
      };
      this.close();
      this.onCreate(payload);
    });
  }

  open(defaultConfig: GameConfig = DEFAULT_GAME_CONFIG): void {
    this.tableMaterial = defaultConfig.table_material;
    this.allowRotation = defaultConfig.allow_rotation;
    this.el.querySelector<HTMLInputElement>('[data-ugc-rot]')!.checked = this.allowRotation;
    this.el.querySelectorAll<HTMLButtonElement>('[data-ugc-table]').forEach((b) => {
      b.classList.toggle('active', b.dataset.ugcTable === this.tableMaterial);
    });
    if (!this.el.open) this.el.showModal();
  }

  close(): void {
    if (this.el.open) this.el.close();
  }
}

export class ResumeConfirmModal {
  readonly el: HTMLDialogElement;
  private titleEl: HTMLElement;
  private descEl: HTMLElement;
  private onChoose: ((mode: 'resume' | 'restart') => void) | null = null;

  constructor() {
    this.el = document.createElement('dialog');
    this.el.className = 'app-dialog';
    this.el.setAttribute('aria-labelledby', 'resume-dialog-title');
    enableDialogLightDismiss(this.el);

    this.el.innerHTML = `
      <div class="dialog-header">
        <h1 id="resume-dialog-title" class="dialog-title">发现未完成的修复案台</h1>
        <button type="button" class="icon-btn" data-close aria-label="关闭">✕</button>
      </div>
      <div class="dialog-body">
        <div data-resume-name style="font-family:var(--font-serif);font-size:17px;color:var(--text-main);"></div>
        <div data-resume-desc style="font-size:13px;color:var(--text-sub);line-height:1.6;"></div>
      </div>
      <div class="dialog-footer">
        <button type="button" class="btn" data-restart>重新摔碎</button>
        <button type="button" class="btn btn-gold" data-resume autofocus>继续修复</button>
      </div>
    `;
    this.titleEl = this.el.querySelector('[data-resume-name]')!;
    this.descEl = this.el.querySelector('[data-resume-desc]')!;
    this.el.querySelector('[data-close]')!.addEventListener('click', () => this.el.close());
    this.el.querySelector('[data-restart]')!.addEventListener('click', () => {
      this.el.close();
      this.onChoose?.('restart');
    });
    this.el.querySelector('[data-resume]')!.addEventListener('click', () => {
      this.el.close();
      this.onChoose?.('resume');
    });
  }

  open(levelName: string, progressText: string, onChoose: (mode: 'resume' | 'restart') => void): void {
    this.onChoose = onChoose;
    this.titleEl.textContent = levelName;
    this.descEl.textContent = `上次已保存进度：${progressText}。是否继续上次修复？`;
    if (!this.el.open) this.el.showModal();
  }
}
