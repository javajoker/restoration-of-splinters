import { loadGameConfig } from './config/gameConfig';
import { getTablePreset } from './config/tables';

const root = document.getElementById('app');
if (root) {
  const cfg = loadGameConfig();
  const table = getTablePreset(cfg.table_material);
  root.textContent = `碎境重构初始化就绪 · 默认案台：${table.name}`;
}
