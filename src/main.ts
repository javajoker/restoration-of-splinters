import './ui/styles.css';
import { AppShell } from './ui/appShell';

const root = document.getElementById('app');
if (root) {
  const app = new AppShell(root);
  void app.start();
}
