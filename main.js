const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const si = require('systeminformation');
const fs = require('fs');
const path = require('path');

let mainWindow;
let monitoringInterval = null;
let logInterval = null;
let logFilePath = '';
let isLogging = false;
let performanceHistory = [];
let alertThresholds = {
  cpu: 80,
  memory: 80,
  disk: 90,
  network: 100
};
let alertHistory = [];
let maxHistoryPoints = 60;
let logIntervalMs = 60000;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 680,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    },
    icon: path.join(__dirname, 'assets', 'icon.png')
  });

  mainWindow.loadFile('index.html');
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  createWindow();
  startMonitoring();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  stopMonitoring();
  stopLogging();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

function startMonitoring() {
  if (monitoringInterval) return;
  
  monitoringInterval = setInterval(async () => {
    try {
      const data = await collectSystemData();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('system-data', data);
      }
      checkAlerts(data);
      
      if (isLogging) {
        addToHistory(data);
      }
    } catch (err) {
      console.error('数据采集错误:', err);
    }
  }, 2000);
}

function stopMonitoring() {
  if (monitoringInterval) {
    clearInterval(monitoringInterval);
    monitoringInterval = null;
  }
}

async function collectSystemData() {
  const [cpu, mem, fsSize, networkStats, processes] = await Promise.all([
    si.currentLoad(),
    si.mem(),
    si.fsSize(),
    si.networkStats(),
    si.processes()
  ]);

  const cpuUsage = cpu.currentLoad;
  const memoryUsage = (mem.active / mem.total) * 100;
  
  let diskUsage = 0;
  if (fsSize && fsSize.length > 0) {
    const mainDisk = fsSize[0];
    diskUsage = mainDisk.use;
  }

  let networkUp = 0;
  let networkDown = 0;
  if (networkStats && networkStats.length > 0) {
    networkStats.forEach(iface => {
      networkUp += iface.tx_sec || 0;
      networkDown += iface.rx_sec || 0;
    });
  }

  const topProcesses = processes.list
    .sort((a, b) => b.cpu - a.cpu)
    .slice(0, 10)
    .map(p => ({
      pid: p.pid,
      name: p.name,
      cpu: parseFloat(p.cpu.toFixed(2)),
      mem: parseFloat(p.mem.toFixed(2)),
      memBytes: Math.round(p.memVsz || p.memRss || 0)
    }));

  return {
    timestamp: new Date().toISOString(),
    cpu: {
      usage: parseFloat(cpuUsage.toFixed(2)),
      cores: cpu.cpus.length,
      coresLoad: cpu.cpus.map(c => parseFloat(c.load.toFixed(2)))
    },
    memory: {
      usage: parseFloat(memoryUsage.toFixed(2)),
      total: mem.total,
      used: mem.active,
      free: mem.available
    },
    disk: {
      usage: parseFloat(diskUsage.toFixed(2)),
      total: fsSize[0] ? fsSize[0].size : 0,
      used: fsSize[0] ? fsSize[0].used : 0,
      fs: fsSize[0] ? fsSize[0].fs : '',
      mount: fsSize[0] ? fsSize[0].mount : ''
    },
    network: {
      up: networkUp,
      down: networkDown,
      upMB: parseFloat((networkUp / 1024 / 1024).toFixed(2)),
      downMB: parseFloat((networkDown / 1024 / 1024).toFixed(2))
    },
    topProcesses
  };
}

function checkAlerts(data) {
  const alerts = [];
  
  if (data.cpu.usage >= alertThresholds.cpu) {
    alerts.push({
      type: 'cpu',
      level: data.cpu.usage >= 95 ? 'critical' : 'warning',
      message: `CPU使用率过高: ${data.cpu.usage}%`,
      value: data.cpu.usage,
      threshold: alertThresholds.cpu,
      timestamp: data.timestamp
    });
  }
  
  if (data.memory.usage >= alertThresholds.memory) {
    alerts.push({
      type: 'memory',
      level: data.memory.usage >= 95 ? 'critical' : 'warning',
      message: `内存使用率过高: ${data.memory.usage}%`,
      value: data.memory.usage,
      threshold: alertThresholds.memory,
      timestamp: data.timestamp
    });
  }
  
  if (data.disk.usage >= alertThresholds.disk) {
    alerts.push({
      type: 'disk',
      level: data.disk.usage >= 98 ? 'critical' : 'warning',
      message: `磁盘使用率过高: ${data.disk.usage}%`,
      value: data.disk.usage,
      threshold: alertThresholds.disk,
      timestamp: data.timestamp
    });
  }
  
  if (alerts.length > 0) {
    alertHistory.unshift(...alerts);
    if (alertHistory.length > 100) {
      alertHistory = alertHistory.slice(0, 100);
    }
    
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('alerts', alerts);
    }
  }
}

function addToHistory(data) {
  performanceHistory.push(data);
  if (performanceHistory.length > 10000) {
    performanceHistory.shift();
  }
}

ipcMain.on('start-logging', async (event) => {
  if (isLogging) {
    event.reply('logging-status', { running: true, file: logFilePath });
    return;
  }

  const result = await dialog.showSaveDialog(mainWindow, {
    title: '保存性能日志',
    defaultPath: `performance_log_${new Date().toISOString().slice(0, 10)}.json`,
    filters: [
      { name: 'JSON 文件', extensions: ['json'] },
      { name: '所有文件', extensions: ['*'] }
    ]
  });

  if (result.canceled) {
    event.reply('logging-status', { running: false, file: '' });
    return;
  }

  logFilePath = result.filePath;
  isLogging = true;
  performanceHistory = [];
  
  if (logInterval) clearInterval(logInterval);
  logInterval = setInterval(() => {
    saveLogToFile();
  }, logIntervalMs);

  event.reply('logging-status', { running: true, file: logFilePath });
});

ipcMain.on('stop-logging', (event) => {
  stopLogging();
  saveLogToFile();
  event.reply('logging-status', { running: false, file: logFilePath, records: performanceHistory.length });
});

function stopLogging() {
  isLogging = false;
  if (logInterval) {
    clearInterval(logInterval);
    logInterval = null;
  }
}

function saveLogToFile() {
  if (!logFilePath || performanceHistory.length === 0) return;
  
  try {
    const logData = {
      startTime: performanceHistory[0]?.timestamp,
      endTime: performanceHistory[performanceHistory.length - 1]?.timestamp,
      recordCount: performanceHistory.length,
      data: performanceHistory
    };
    fs.writeFileSync(logFilePath, JSON.stringify(logData, null, 2));
  } catch (err) {
    console.error('保存日志失败:', err);
  }
}

ipcMain.on('get-logging-status', (event) => {
  event.reply('logging-status', { 
    running: isLogging, 
    file: logFilePath,
    records: performanceHistory.length
  });
});

ipcMain.on('get-alert-history', (event) => {
  event.reply('alert-history', alertHistory);
});

ipcMain.on('update-thresholds', (event, thresholds) => {
  alertThresholds = { ...alertThresholds, ...thresholds };
  event.reply('thresholds-updated', alertThresholds);
});

ipcMain.on('get-thresholds', (event) => {
  event.reply('thresholds-data', alertThresholds);
});

ipcMain.on('export-report', async (event) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: '导出性能报告',
    defaultPath: `performance_report_${new Date().toISOString().slice(0, 10)}.csv`,
    filters: [
      { name: 'CSV 文件', extensions: ['csv'] },
      { name: 'JSON 文件', extensions: ['json'] },
      { name: '所有文件', extensions: ['*'] }
    ]
  });

  if (result.canceled) return;

  const filePath = result.filePath;
  
  try {
    if (filePath.endsWith('.csv')) {
      exportCSV(filePath);
    } else {
      exportJSON(filePath);
    }
    event.reply('export-success', { file: filePath });
  } catch (err) {
    event.reply('export-error', { error: err.message });
  }
});

function exportCSV(filePath) {
  const headers = '时间,CPU使用率(%),内存使用率(%),磁盘使用率(%),网络上传(MB/s),网络下载(MB/s)\n';
  const rows = performanceHistory.map(d => [
    d.timestamp,
    d.cpu.usage,
    d.memory.usage,
    d.disk.usage,
    d.network.upMB,
    d.network.downMB
  ].join(','));
  
  fs.writeFileSync(filePath, headers + rows.join('\n'), 'utf-8');
}

function exportJSON(filePath) {
  const report = {
    generatedAt: new Date().toISOString(),
    startTime: performanceHistory[0]?.timestamp || 'N/A',
    endTime: performanceHistory[performanceHistory.length - 1]?.timestamp || 'N/A',
    recordCount: performanceHistory.length,
    summary: generateSummary(),
    alerts: alertHistory,
    data: performanceHistory
  };
  fs.writeFileSync(filePath, JSON.stringify(report, null, 2));
}

function generateSummary() {
  if (performanceHistory.length === 0) return {};
  
  const cpuValues = performanceHistory.map(d => d.cpu.usage);
  const memValues = performanceHistory.map(d => d.memory.usage);
  const diskValues = performanceHistory.map(d => d.disk.usage);
  
  return {
    cpu: {
      avg: parseFloat((cpuValues.reduce((a, b) => a + b, 0) / cpuValues.length).toFixed(2)),
      max: Math.max(...cpuValues),
      min: Math.min(...cpuValues)
    },
    memory: {
      avg: parseFloat((memValues.reduce((a, b) => a + b, 0) / memValues.length).toFixed(2)),
      max: Math.max(...memValues),
      min: Math.min(...memValues)
    },
    disk: {
      avg: parseFloat((diskValues.reduce((a, b) => a + b, 0) / diskValues.length).toFixed(2)),
      max: Math.max(...diskValues),
      min: Math.min(...diskValues)
    }
  };
}

ipcMain.on('get-history-data', (event) => {
  event.reply('history-data', performanceHistory.slice(-maxHistoryPoints));
});

ipcMain.on('set-log-interval', (event, ms) => {
  logIntervalMs = ms;
  if (isLogging && logInterval) {
    clearInterval(logInterval);
    logInterval = setInterval(() => {
      saveLogToFile();
    }, logIntervalMs);
  }
  event.reply('log-interval-updated', logIntervalMs);
});
