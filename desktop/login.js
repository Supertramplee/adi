const cells = document.querySelector('#cells');
for (let y = -10; y < 10; y++) {
  for (let x = -10; x < 10; x++) {
    if (Math.hypot(Math.abs(x + .5) + .5, Math.abs(y + .5) + .5) > 10.45) continue;
    const value = Math.sin(123.31 * x + 39.3 * y + 7) * 43758.54;
    const intensity = value - Math.floor(value);
    if (intensity < .54) continue;
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    const attributes = {
      x: x * 14 + 1, y: y * 14 + 1, width: 12, height: 12, rx: 1,
      fill: intensity > .97 ? '#7df8e2' : '#aedfff',
      opacity: (intensity - .52) ** 2 * 3.3,
    };
    for (const [key, attribute] of Object.entries(attributes)) rect.setAttribute(key, attribute);
    cells.appendChild(rect);
  }
}

const login = window.platformLogin;
const startup = document.querySelector('#startup');

function demo() {
  document.querySelector('main').replaceChildren(document.querySelector('#demo').content.cloneNode(true));
  const form = document.querySelector('form');
  const submit = form.querySelector('button');
  const accounts = form.querySelector('fieldset');
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const user = new FormData(form).get('user');
    submit.disabled = accounts.disabled = true;
    submit.firstElementChild.textContent = '正在打开工作台…';
    form.querySelector('output').value = '';
    try {
      await login.enter(user);
    } catch {
      submit.disabled = accounts.disabled = false;
      submit.firstElementChild.textContent = '进入工作台';
      form.querySelector('output').value = '登录失败，请重新选择演示账号后重试。';
    }
  };
}

function center({ url, remember = true, notice = '' }) {
  const form = document.querySelector('#center');
  const address = form.querySelector('#url');
  const test = form.querySelector('#test');
  const keep = form.querySelector('#remember');
  const switchAccount = form.querySelector('#switch-account');
  const submit = form.querySelector('button[type=submit]');
  const idleLabel = submit.firstElementChild.textContent;
  const cancel = form.querySelector('#cancel');
  const error = form.querySelector('output');
  const report = (status, title, detail) => {
    form.querySelector('#site').dataset.status = status;
    const name = form.querySelector('#site-name');
    const issuer = form.querySelector('#issuer');
    name.textContent = name.title = title;
    issuer.textContent = issuer.title = detail;
  };
  startup.remove();
  document.querySelector('#demo').remove();
  form.hidden = false;
  address.value = url || '';
  keep.checked = remember;
  error.value = notice;
  let generation = 0;
  address.oninput = () => {
    ++generation;
    error.value = '';
    test.disabled = false;
    report('idle', '尚未连接', '点击「测试连接」核对站点和登录来源。');
  };
  async function probe() {
    if (!address.reportValidity()) return;
    const current = ++generation;
    test.disabled = true;
    report('waiting', '正在测试连接…', address.value);
    try {
      const site = await login.site(address.value.trim());
      if (current === generation) report('ready', site.name || site.siteId, '登录来源  ' + site.issuer);
    } catch {
      if (current === generation) report('error', '无法连接配置中心', '请检查地址和网络，然后重新测试。');
    } finally {
      if (current === generation) test.disabled = false;
    }
  }
  function pending(busy) {
    address.disabled = test.disabled = submit.disabled = keep.disabled = switchAccount.disabled = busy;
    cancel.hidden = !busy;
    submit.firstElementChild.textContent = busy ? '等待浏览器登录…' : idleLabel;
  }
  async function signIn(force) {
    if (submit.disabled || !address.reportValidity()) return;
    const current = ++generation;
    pending(true);
    error.value = '';
    try {
      await login.enter(address.value.trim(), { remember: keep.checked, switchAccount: force });
      if (current === generation) {
        cancel.hidden = true;
        submit.firstElementChild.textContent = '正在打开工作台…';
      }
    } catch {
      if (current !== generation) return;
      pending(false);
      error.value = '登录未完成。请检查站点连接和浏览器登录状态后重试。';
    }
  }
  form.onsubmit = event => {
    event.preventDefault();
    return signIn(false);
  };
  switchAccount.onclick = () => signIn(true);
  cancel.onclick = async () => {
    ++generation;
    cancel.disabled = true;
    try {
      await login.cancel();
      error.value = '';
    } catch {
      error.value = '未能取消登录，请重试。';
    } finally {
      cancel.disabled = false;
      pending(false);
    }
  };
  test.onclick = () => { error.value = ''; return probe(); };
  if (address.value) void probe();
}

async function start() {
  try {
    const info = await login.info();
    if (info.demo) demo();
    else center(info);
  } catch {
    startup.textContent = '无法读取连接设置，请重新打开应用。';
  }
}
void start();
