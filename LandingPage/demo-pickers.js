(() => {
  const form = document.getElementById('demoForm');
  const pickerList = [];
  const pad = value => String(value).padStart(2, '0');
  const dateLabel = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium' });
  const monthLabel = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric' });
  const dateKey = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const parseDate = value => new Date(...value.split('-').map((part, index) => Number(part) - (index === 1 ? 1 : 0)));
  const timeLabel = value => {
    const [hour, minute] = value.split(':').map(Number);
    return `${hour % 12 || 12}:${pad(minute)} ${hour < 12 ? 'AM' : 'PM'}`;
  };

  function button(label, action, className) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = className;
    element.textContent = label;
    element.addEventListener('click', action);
    return element;
  }

  function addPicker(id, placeholder, format, render) {
    const input = document.getElementById(id);
    const field = input.parentElement;
    const label = field.querySelector('label');
    const panel = document.createElement('div');
    panel.id = id + 'Picker';
    panel.className = 'demo-picker-panel demo-picker-floating';
    panel.hidden = true;
    const topLayer = typeof panel.showPopover === 'function';
    if (topLayer) panel.setAttribute('popover', 'manual');
    const trigger = button(placeholder, () => panel.hidden ? open() : close(true), 'demo-picker-trigger');
    trigger.id = id + 'Trigger';
    trigger.setAttribute('aria-controls', panel.id);
    trigger.setAttribute('aria-expanded', 'false');
    label.id = id + 'Label';
    label.htmlFor = trigger.id;
    trigger.setAttribute('aria-labelledby', label.id + ' ' + trigger.id);
    const description = input.getAttribute('aria-describedby');
    if (description) trigger.setAttribute('aria-describedby', description);
    input.hidden = true;
    input.after(trigger, panel);
    field.classList.add('demo-picker-field');

    const error = input.required ? document.createElement('small') : null;
    if (error) {
      error.id = id + 'Error';
      error.className = 'demo-error';
      error.setAttribute('role', 'alert');
      error.hidden = true;
      panel.after(error);
      input.addEventListener('invalid', event => {
        event.preventDefault();
        trigger.setAttribute('aria-invalid', 'true');
        trigger.setAttribute('aria-describedby', [description, error.id].filter(Boolean).join(' '));
        error.textContent = placeholder + ' to continue.';
        error.hidden = false;
        trigger.focus();
      });
    }
    const sync = () => {
      trigger.textContent = input.value ? format(input.value) : placeholder;
      if (error && input.value) {
        trigger.removeAttribute('aria-invalid');
        if (description) trigger.setAttribute('aria-describedby', description);
        else trigger.removeAttribute('aria-describedby');
        error.hidden = true;
      }
    };
    function close(restoreFocus = false) {
      if (topLayer && panel.matches(':popover-open')) panel.hidePopover();
      panel.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
      if (restoreFocus) trigger.focus({ preventScroll: true });
    }
    input.addEventListener('change', () => {
      sync();
      if (!panel.hidden) close();
    });
    function select(value) {
      input.value = value;
      close(true);
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    function open() {
      pickerList.forEach(picker => picker.close());
      panel.replaceChildren();
      render(panel, select, input.value, input);
      panel.hidden = false;
      if (topLayer) {
        const bounds = trigger.getBoundingClientRect();
        const below = window.innerHeight - bounds.bottom - 12;
        const above = bounds.top - 12;
        const width = Math.min(
          input.tagName === 'SELECT' ? bounds.width : Math.max(264, bounds.width),
          window.innerWidth - 24,
        );
        const left = Math.max(12, Math.min(bounds.left, window.innerWidth - width - 12));
        panel.style.width = `${width}px`;
        panel.style.left = `${left}px`;
        panel.style.maxHeight = `${Math.max(below, above) - 4}px`;
        panel.showPopover();
        const height = panel.offsetHeight;
        panel.style.top = `${below >= height || below >= above ? bounds.bottom + 4 : bounds.top - height - 4}px`;
      }
      trigger.setAttribute('aria-expanded', 'true');
      (panel.querySelector('[aria-pressed="true"]') || panel.querySelector('button, input')).focus({ preventScroll: true });
    }
    field.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !panel.hidden) {
        event.preventDefault();
        close(true);
      }
    });
    if (topLayer) {
      const closeOnScroll = event => {
        if (!panel.hidden && !panel.contains(event.target)) close();
      };
      window.addEventListener('scroll', closeOnScroll, true);
      window.addEventListener('resize', () => close());
    }
    pickerList.push({ field, close, sync });
    sync();
  }

  function renderOptions(panel, select, value, input) {
    for (const option of input.options) {
      const item = button(option.textContent, () => select(option.value), 'demo-picker-option');
      item.setAttribute('aria-pressed', String(option.value === value));
      panel.append(item);
    }
  }

  addPicker('clinicBarangay', 'Select barangay', value => value, renderOptions);
  addPicker('clinicMunicipality', 'Select a municipality or city', value => value, renderOptions);
  addPicker('clinicProvince', 'Select a province', value => value, renderOptions);
  addPicker('ownerPosition', 'Select your role', value => value, renderOptions);

  addPicker('demoDate', 'Select date', value => dateLabel.format(parseDate(value)), (panel, select, value) => {
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila', dateStyle: 'short' }).format(new Date());
    const date = parseDate(value || today);
    const month = new Date(date.getFullYear(), date.getMonth(), 1);
    const header = document.createElement('div');
    const title = document.createElement('strong');
    title.setAttribute('aria-live', 'polite');
    header.className = 'demo-calendar-header';
    const previous = button('‹', () => shift(-1), 'demo-calendar-nav');
    const next = button('›', () => shift(1), 'demo-calendar-nav');
    previous.setAttribute('aria-label', 'Previous month');
    next.setAttribute('aria-label', 'Next month');
    header.append(previous, title, next);
    const grid = document.createElement('div');
    grid.className = 'demo-calendar-grid';
    panel.append(header, grid, button('Clear date', () => select(''), 'demo-picker-clear'));
    function shift(direction) {
      month.setMonth(month.getMonth() + direction);
      draw();
    }
    function draw() {
      title.textContent = monthLabel.format(month);
      grid.replaceChildren();
      for (const weekday of ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']) {
        const heading = document.createElement('span');
        heading.textContent = weekday;
        grid.append(heading);
      }
      for (let index = 0; index < month.getDay(); index++) grid.append(document.createElement('span'));
      const lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
      for (let day = 1; day <= lastDay; day++) {
        const date = new Date(month.getFullYear(), month.getMonth(), day);
        const key = dateKey(date);
        const item = button(day, () => select(key), 'demo-calendar-day');
        item.setAttribute('aria-label', dateLabel.format(date));
        item.setAttribute('aria-pressed', String(key === value));
        if (key === today) item.setAttribute('aria-current', 'date');
        grid.append(item);
      }
    }
    draw();
  });

  addPicker('demoTime', 'Select time', timeLabel, (panel, select, value) => {
    for (const [label, start, end] of [['Morning', 8, 12], ['Afternoon', 12, 17], ['Evening', 17, 20]]) {
      const heading = document.createElement('strong');
      heading.className = 'demo-time-heading';
      heading.textContent = label;
      const grid = document.createElement('div');
      grid.className = 'demo-time-grid';
      for (let slot = start * 2; slot < end * 2; slot++) {
        const key = `${pad(Math.floor(slot / 2))}:${slot % 2 ? '30' : '00'}`;
        const item = button(timeLabel(key), () => select(key), 'demo-time-slot');
        item.setAttribute('aria-pressed', String(key === value));
        grid.append(item);
      }
      panel.append(heading, grid);
    }
    const custom = document.createElement('input');
    custom.type = 'text';
    custom.inputMode = 'text';
    custom.id = 'demoCustomTime';
    custom.placeholder = 'HH:MM';
    custom.value = value;
    const label = document.createElement('label');
    label.htmlFor = custom.id;
    label.textContent = 'Other time (24-hour format)';
    const apply = () => {
      const time = custom.value.trim();
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
        custom.setCustomValidity('Enter a time from 00:00 to 23:59.');
        custom.reportValidity();
        custom.setCustomValidity('');
      } else {
        select(time);
      }
    };
    custom.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); apply(); }
    });
    panel.append(label, custom, button('Apply time', apply, 'demo-picker-clear'), button('Clear time', () => select(''), 'demo-picker-clear'));
  });

  document.addEventListener('click', event => {
    pickerList.forEach(picker => { if (!picker.field.contains(event.target)) picker.close(); });
  });
  form.addEventListener('reset', () => queueMicrotask(() => {
    pickerList.forEach(picker => { picker.close(); picker.sync(); });
  }));
})();
