const { ipcRenderer } = require('electron');

let cpuMemoryChart;
let networkChart;
let cpuData = [];
let memoryData = [];
let networkUpData = [];
let networkDownData = [];
let labels = [];
let maxDataPoints = 30;
let currentSort = 'cpu';
let currentProcesses = [];
let alertCount = 0;

document.addEventListener('DOMContentLoaded', () => {
  initCharts();
  bindEvents();
  ipcRenderer.send('get-thresholds');
  ipcRenderer.send('get-logging-status');
  ipcRenderer.send('get-alert-history');
});

function initCharts() {
  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: {
      duration: 300
    },
    plugins: {
      legend: {
        display: true,
        position: 'top',
        labels: {
          color: '#94a3b8',
          font: { size: 12 }
        }
      }
    },
    scales: {
      x: {
        grid: {
          color: 'rgba(71, 85, 105, 0.3)'
        },
        ticks: {
          color: '#94a3b8',
          font: { size: 10 },
          maxRotation: 0,
          maxTicksLimit: 6
        }
      },
      y: {
        min: 0,
        max: 100,
        grid: {
          color: 'rgba(71, 85, 105, 0.3)'
        },
        ticks: {
          color: '#94a3b8',
          font: { size: 10 },
          callback: value => value + '%'
        }
      }
    }
  };

  const cpuMemoryCtx = document.getElementById('cpuMemoryChart').getContext('2d');
  cpuMemoryChart = new Chart(cpuMemoryCtx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: [
        {
          label: 'CPU 使用率',
          data: cpuData,
          borderColor: '#7c3aed',
          backgroundColor: 'rgba(124, 58, 237, 0.1)',
          borderWidth: 2,
          fill: true,
          tension: 0.4,
          pointRadius: 0,
          pointHoverRadius: 4
        },
        {
          label: '内存使用率',
          data: memoryData,
          borderColor: '#10b981',
          backgroundColor: 'rgba(16, 185, 129, 0.1)',
          borderWidth: 2,
          fill: true,
          tension: 0.4,
          pointRadius: 0,
          pointHoverRadius: 4
        }
      ]
    },
    options: chartOptions
  });

  const networkCtx = document.getElementById('networkChart').getContext('2d');
  networkChart = new Chart(networkCtx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: [
        {
          label: '上传 (MB/s)',
          data: networkUpData,
          borderColor: '#f59e0b',
          backgroundColor: 'rgba(245, 158, 11, 0.1)',
          borderWidth: 2,
          fill: true,
          tension: 0.4,
          pointRadius: 0,
          pointHoverRadius: 4
        },
        {
          label: '下载 (MB/s)',
          data: networkDownData,
          borderColor: '#3b82f6',
          backgroundColor: 'rgba(59, 130, 246, 0.1)',
          borderWidth: 2,
          fill: true,
          tension: 0.4,
          pointRadius: 0,
          pointHoverRadius: 4
        }
      ]
    },
    options: {
      ...chartOptions,
      scales: {
        ...chartOptions.scales,
        y: {
          ...chartOptions.scales.y,
          max: undefined,
          ticks: {
            color: '#94a3b8',
            font: { size: 10 },
            callback: value => value.toFixed(2) + ' MB/s'
          }
        }
      }
    }
  });
}

function bindEvents() {
  document.getElementById('btnStartLog').addEventListener('click', () => {
    ipcRenderer.send('start-logging');
  });

  document.getElementById('btnStopLog').addEventListener('click', () => {
    ipcRenderer.send('stop-logging');
  });

  document.getElementById('btnExport').addEventListener('click', () => {
    ipcRenderer.send('export-report');
  });

  document.getElementById('btnSettings').addEventListener('click', () => {
    openSettings();
  });

  document.getElementById('btnCloseSettings').addEventListener('click', closeSettings);
  document.getElementById('btnCancelSettings').addEventListener('click', closeSettings);
  document.getElementById('btnSaveSettings').addEventListener('click', saveSettings);

  document.querySelectorAll('.sort-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.sort-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      currentSort = tab.dataset.sort;
      renderProcesses(currentProcesses);
    });
  });

  document.getElementById('cpuThreshold').addEventListener('input', (e) => {
    document.getElementById('cpuThresholdValue').textContent = e.target.value + '%';
  });

  document.getElementById('memoryThreshold').addEventListener('input', (e) => {
    document.getElementById('memoryThresholdValue').textContent = e.target.value + '%';
  });

  document.getElementById('diskThreshold').addEventListener('input', (e) => {
    document.getElementById('diskThresholdValue').textContent = e.target.value + '%';
  });

  document.getElementById('logInterval').addEventListener('input', (e) => {
    document.getElementById('logIntervalValue').textContent = e.target.value + '秒';
  });
}

ipcRenderer.on('system-data', (event, data) => {
  updateStats(data);
  updateCharts(data);
  currentProcesses = data.topProcesses;
  renderProcesses(currentProcesses);
});

ipcRenderer.on('alerts', (event, alerts) => {
  alerts.forEach(alert => {
    addAlert(alert);
  });
  
  if (alerts.some(a => a.level === 'critical')) {
    showToast('error', '严重告警：系统资源严重不足！');
  } else if (alerts.length > 0) {
    showToast('warning', '告警：系统资源使用率过高');
  }
});

ipcRenderer.on('alert-history', (event, history) => {
  const alertList = document.getElementById('alertList');
  alertList.innerHTML = '';
  
  if (history.length === 0) {
    alertList.innerHTML = '<div class="empty-state">暂无告警</div>';
    return;
  }
  
  history.slice(0, 50).forEach(alert => {
    addAlertItem(alert);
  });
  
  alertCount = history.length;
  document.getElementById('alertCount').textContent = alertCount;
});

ipcRenderer.on('logging-status', (event, status) => {
  updateLoggingStatus(status);
});

ipcRenderer.on('thresholds-data', (event, thresholds) => {
  document.getElementById('cpuThreshold').value = thresholds.cpu;
  document.getElementById('cpuThresholdValue').textContent = thresholds.cpu + '%';
  document.getElementById('memoryThreshold').value = thresholds.memory;
  document.getElementById('memoryThresholdValue').textContent = thresholds.memory + '%';
  document.getElementById('diskThreshold').value = thresholds.disk;
  document.getElementById('diskThresholdValue').textContent = thresholds.disk + '%';
});

ipcRenderer.on('thresholds-updated', (event, thresholds) => {
  showToast('success', '告警阈值设置已保存');
  closeSettings();
});

ipcRenderer.on('export-success', (event, data) => {
  showToast('success', `报告已导出到: ${data.file}`);
});

ipcRenderer.on('export-error', (event, data) => {
  showToast('error', `导出失败: ${data.error}`);
});

function updateStats(data) {
  document.getElementById('cpuValue').textContent = data.cpu.usage.toFixed(1);
  document.getElementById('cpuCores').textContent = data.cpu.cores;
  document.getElementById('cpuBar').style.width = data.cpu.usage + '%';
  
  document.getElementById('memoryValue').textContent = data.memory.usage.toFixed(1);
  document.getElementById('memoryUsed').textContent = formatBytes(data.memory.used);
  document.getElementById('memoryTotal').textContent = formatBytes(data.memory.total);
  document.getElementById('memoryBar').style.width = data.memory.usage + '%';
  
  document.getElementById('diskValue').textContent = data.disk.usage.toFixed(1);
  document.getElementById('diskUsed').textContent = formatBytes(data.disk.used);
  document.getElementById('diskTotal').textContent = formatBytes(data.disk.total);
  document.getElementById('diskBar').style.width = data.disk.usage + '%';
  
  document.getElementById('networkUp').textContent = data.network.upMB.toFixed(2);
  document.getElementById('networkDown').textContent = data.network.downMB.toFixed(2);
}

function updateCharts(data) {
  const time = new Date(data.timestamp);
  const timeStr = time.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  
  labels.push(timeStr);
  cpuData.push(data.cpu.usage);
  memoryData.push(data.memory.usage);
  networkUpData.push(data.network.upMB);
  networkDownData.push(data.network.downMB);
  
  if (labels.length > maxDataPoints) {
    labels.shift();
    cpuData.shift();
    memoryData.shift();
    networkUpData.shift();
    networkDownData.shift();
  }
  
  cpuMemoryChart.update('none');
  networkChart.update('none');
}

function renderProcesses(processes) {
  const processList = document.getElementById('processList');
  
  if (!processes || processes.length === 0) {
    processList.innerHTML = '<div class="loading">加载中...</div>';
    return;
  }

  const sorted = [...processes].sort((a, b) => {
    return currentSort === 'cpu' ? b.cpu - a.cpu : b.mem - a.mem;
  });

  processList.innerHTML = sorted.map((p, index) => {
    const cpuColor = p.cpu >= 50 ? 'var(--danger-color)' : p.cpu >= 20 ? 'var(--warning-color)' : 'var(--text-primary)';
    const memColor = p.mem >= 50 ? 'var(--danger-color)' : p.mem >= 20 ? 'var(--warning-color)' : 'var(--text-primary)';
    
    return `
      <div class="process-item">
        <div class="process-rank">${index + 1}</div>
        <div class="process-icon">📄</div>
        <div class="process-name">${escapeHtml(p.name)}
          <span class="process-pid">PID: ${p.pid}</span>
        </div>
        <div class="process-stats">
          <div class="process-stat">
            <div class="process-stat-label">CPU</div>
            <div class="process-stat-value" style="color: ${cpuColor}">${p.cpu.toFixed(1)}%</div>
          </div>
          <div class="process-stat">
            <div class="process-stat-label">内存</div>
            <div class="process-stat-value" style="color: ${memColor}">${p.mem.toFixed(1)}%</div>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function addAlert(alert) {
  alertCount++;
  document.getElementById('alertCount').textContent = alertCount;
  
  const alertList = document.getElementById('alertList');
  const emptyState = alertList.querySelector('.empty-state');
  if (emptyState) emptyState.remove();
  
  addAlertItem(alert, true);
  
  const items = alertList.querySelectorAll('.alert-item');
  if (items.length > 50) {
    items[items.length - 1].remove();
  }
}

function addAlertItem(alert, prepend = false) {
  const alertList = document.getElementById('alertList');
  
  const icon = alert.level === 'critical' ? '🚨' : '⚠️';
  const time = new Date(alert.timestamp).toLocaleString('zh-CN');
  
  const item = document.createElement('div');
  item.className = `alert-item alert-level-${alert.level}`;
  item.innerHTML = `
    <div class="alert-icon">${icon}</div>
    <div class="alert-content">
      <div class="alert-message">${escapeHtml(alert.message)}</div>
      <div class="alert-time">${time}</div>
    </div>
  `;
  
  if (prepend) {
    alertList.insertBefore(item, alertList.firstChild);
  } else {
    alertList.appendChild(item);
  }
}

function updateLoggingStatus(status) {
  const btnStart = document.getElementById('btnStartLog');
  const btnStop = document.getElementById('btnStopLog');
  const statusDot = document.getElementById('statusDot');
  const statusText = document.getElementById('statusText');
  
  if (status.running) {
    btnStart.disabled = true;
    btnStop.disabled = false;
    statusDot.classList.add('active');
    statusText.textContent = `记录中 (${status.records || 0}条)`;
  } else {
    btnStart.disabled = false;
    btnStop.disabled = true;
    statusDot.classList.remove('active');
    if (status.records) {
      statusText.textContent = `已记录 ${status.records} 条`;
    } else {
      statusText.textContent = '待机中';
    }
  }
}

function openSettings() {
  document.getElementById('settingsModal').classList.add('active');
}

function closeSettings() {
  document.getElementById('settingsModal').classList.remove('active');
}

function saveSettings() {
  const thresholds = {
    cpu: parseInt(document.getElementById('cpuThreshold').value),
    memory: parseInt(document.getElementById('memoryThreshold').value),
    disk: parseInt(document.getElementById('diskThreshold').value)
  };
  
  const logIntervalSec = parseInt(document.getElementById('logInterval').value);
  
  ipcRenderer.send('update-thresholds', thresholds);
  ipcRenderer.send('set-log-interval', logIntervalSec * 1000);
}

function showToast(type, message) {
  const container = document.getElementById('toastContainer');
  
  const icons = {
    success: '✅',
    error: '❌',
    warning: '⚠️',
    info: 'ℹ️'
  };
  
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    <div class="toast-icon">${icons[type]}</div>
    <div class="toast-message">${escapeHtml(message)}</div>
  `;
  
  container.appendChild(toast);
  
  setTimeout(() => {
    toast.style.animation = 'toastIn 0.3s ease reverse';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

function formatBytes(bytes) {
  if (bytes === 0) return '0';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
