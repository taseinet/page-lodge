// 动效按需加载。样式就绪前继续显示完整的静态原画。
const sheet = document.createElement('link');
sheet.rel = 'stylesheet';
sheet.href = 'lake-motion.css';
await new Promise((resolve, reject) => {
  sheet.onload = resolve;
  sheet.onerror = reject;
  document.head.append(sheet);
});

const scene = document.querySelector('.scenery');
const breeze = document.createElement('div');
breeze.className = 'breeze';
breeze.setAttribute('aria-hidden', 'true');
breeze.innerHTML = `
  <span class="flock"><i></i><i></i><i></i><i></i><i></i></span>
  <span class="flock far"><i></i><i></i><i></i></span>
  <span class="glints"></span><span class="glints east"></span><span class="eddy"></span>
  <div class="passage">
    <div class="skiff">
      <svg viewBox="-36 -24 120 48">
        <use href="lake.svg#hull"/>
        <use href="lake.svg#oar" class="oar"/>
        <use href="lake.svg#boatman" class="owner"/>
      </svg>
      <span class="eddy"></span>
    </div>
  </div>`;

let inView = false;
function pauseWhenHidden() {
  breeze.classList.toggle('asleep', document.hidden || !inView);
}
const observer = new IntersectionObserver(([entry]) => {
  inView = entry.isIntersecting;
  pauseWhenHidden();
});

export function showMotion(mode) {
  if (mode === 'still') {
    delete scene.dataset.motion;
    breeze.remove();
    observer.disconnect();
    document.removeEventListener('visibilitychange', pauseWhenHidden);
    return;
  }
  scene.dataset.motion = mode;
  if (breeze.isConnected) return;
  scene.append(breeze);
  observer.observe(scene);
  document.addEventListener('visibilitychange', pauseWhenHidden);
  pauseWhenHidden();
}
