// sidebar.js
// Logic for the Session Capsule Sidebar Extension.

// State Variables
let savedSessions = [];
let maxSessionsLimit = 10;
let dedupeOnSave = true;
let searchQuery = '';
let schedules = [];
const expandedSessionIds = new Set();
const openScheduleSessionIds = new Set();
let renamingSessionId = null;

// DOM Elements
const sessionNameInput = document.getElementById('session-name-input');
const saveSessionBtn = document.getElementById('save-session-btn');
const sessionsList = document.getElementById('sessions-list');
const emptyState = document.getElementById('empty-state');
const sessionCountSpan = document.getElementById('session-count');
const toggleSettingsBtn = document.getElementById('toggle-settings-btn');
const closeSettingsBtn = document.getElementById('close-settings-btn');
const settingsPanel = document.getElementById('settings-panel');
const maxSessionsInput = document.getElementById('max-sessions-input');
const exportAllBtn = document.getElementById('export-all-btn');
const importSessionsBtn = document.getElementById('import-sessions-btn');
const importSessionsInput = document.getElementById('import-sessions-input');
const clearAllBtn = document.getElementById('clear-all-btn');
const toastContainer = document.getElementById('toast-container');
const sessionTagsInput = document.getElementById('session-tags-input');
const searchInput = document.getElementById('search-input');
const appMain = document.querySelector('.app-main');
const themeSelect = document.getElementById('theme-select');
const versionText = document.getElementById('version-text');

// Apply Theme Mode (system, light, dark)
function applyTheme(theme) {
  const root = document.documentElement;
  root.classList.remove('theme-light', 'theme-dark');
  if (theme === 'light') {
    root.classList.add('theme-light');
  } else if (theme === 'dark') {
    root.classList.add('theme-dark');
  }
}

// Initialize Sidebar
document.addEventListener('DOMContentLoaded', () => {
  initApp();
  setupEventListeners();
});

// Initialize Application Settings and Sessions
async function initApp() {
  // Sync footer version with manifest version when available
  if (versionText && typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getManifest === 'function') {
    const manifest = chrome.runtime.getManifest();
    if (manifest && manifest.version) {
      versionText.textContent = `Session Capsule v${manifest.version}`;
    }
  }

  // Update name input with auto-generated default
  refreshDefaultSessionName();

  // Load data from chrome.storage.local (with preview fallback)
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(['saved_sessions', 'max_sessions', 'theme', 'schedules'], (result) => {
      if (chrome.runtime.lastError) {
        console.error("Error reading storage on startup:", chrome.runtime.lastError);
        return;
      }

      // Safe, non-destructive read with old-format tolerance
      // Existing stored sessions are NEVER modified or stripped on startup
      if (result && result.saved_sessions !== undefined) {
        let needsIdPersistence = false;
        savedSessions = (Array.isArray(result.saved_sessions) ? result.saved_sessions : []).map((session, index) => {
          if (!session || typeof session !== 'object') return null;
          let id = session.id;
          if (!id) {
            id = 'session_' + (session.timestamp || Date.now()) + '_' + index;
            needsIdPersistence = true;
          }
          return {
            ...session,
            id: id,
            name: (typeof session.name === 'string' && session.name.trim()) ? session.name.trim() : 'Untitled session',
            timestamp: (typeof session.timestamp === 'number' && !isNaN(session.timestamp)) ? session.timestamp : Date.now(),
            tags: Array.isArray(session.tags) ? session.tags : [],
            tabs: Array.isArray(session.tabs) ? session.tabs.map(t => {
              if (!t || typeof t !== 'object') {
                return { title: 'Untitled Tab', url: '', favIconUrl: '' };
              }
              return {
                title: (typeof t.title === 'string' && t.title.trim()) ? t.title.trim() : (t.url || 'Untitled Tab'),
                url: typeof t.url === 'string' ? t.url : '',
                favIconUrl: typeof t.favIconUrl === 'string' ? t.favIconUrl : ''
              };
            }) : []
          };
        }).filter(Boolean);

        // Only persist if a session.id was genuinely missing, preserving all sessions and tabs untouched
        if (needsIdPersistence) {
          chrome.storage.local.set({ saved_sessions: savedSessions });
        }
      }

      if (result && result.max_sessions !== undefined) {
        maxSessionsLimit = parseInt(result.max_sessions, 10);
        if (isNaN(maxSessionsLimit) || maxSessionsLimit < 1) maxSessionsLimit = 10;
        maxSessionsInput.value = maxSessionsLimit;
      }

      // Theme setup
      const savedTheme = (result && result.theme) || 'system';
      if (themeSelect) {
        themeSelect.value = savedTheme;
      }
      applyTheme(savedTheme);

      schedules = (result && Array.isArray(result.schedules)) ? result.schedules : [];
      
      renderSessions();
    });
  } else {
    // Development / Browser preview fallback sessions
    savedSessions = [
      {
        id: 'session-demo-1',
        name: 'Work & Research Project',
        timestamp: Date.now() - 3600000 * 2,
        tags: ['work', 'docs'],
        tabs: [
          { title: 'Google Chrome - Features & Speed', url: 'https://www.google.com/chrome' },
          { title: 'GitHub - Repository Dashboard', url: 'https://github.com' },
          { title: 'MDN Web Docs - HTML, CSS & JavaScript', url: 'https://developer.mozilla.org' }
        ]
      }
    ];
    renderSessions();
  }
}

// Set Event Listeners
function setupEventListeners() {
  // Save Session
  saveSessionBtn.addEventListener('click', saveCurrentSession);
  
  // Settings Panel Toggles
  toggleSettingsBtn.addEventListener('click', () => {
    refreshDefaultSessionName();
    settingsPanel.classList.add('open');
  });
  
  closeSettingsBtn.addEventListener('click', () => {
    settingsPanel.classList.remove('open');
  });

  // Settings: Max Sessions Change
  maxSessionsInput.addEventListener('change', handleMaxSessionsChange);

  // Settings: Theme Change
  if (themeSelect) {
    themeSelect.addEventListener('change', (e) => {
      const selectedTheme = e.target.value;
      chrome.storage.local.set({ theme: selectedTheme }, () => {
        applyTheme(selectedTheme);
        showToast(`Theme set to ${selectedTheme === 'system' ? 'System Default' : selectedTheme === 'light' ? 'Light Mode' : 'Dark Mode'}.`, 'success');
      });
    });
  }

  // Settings: Export & Import
  if (exportAllBtn) {
    exportAllBtn.addEventListener('click', exportAllSessions);
  }
  if (importSessionsBtn && importSessionsInput) {
    importSessionsBtn.addEventListener('click', () => {
      importSessionsInput.click();
    });
    importSessionsInput.addEventListener('change', handleImportFile);
  }

  // Settings: Reset All
  clearAllBtn.addEventListener('click', handleClearAll);

  // Allow saving by pressing Enter in input field
  sessionNameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      saveCurrentSession();
    }
  });

  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    renderSessions();
  });

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.schedules) {
        schedules = changes.schedules.newValue || [];
        renderSessions();
      }
      if (changes.saved_sessions) {
        if (changes.saved_sessions.newValue !== undefined) {
          savedSessions = (Array.isArray(changes.saved_sessions.newValue) ? changes.saved_sessions.newValue : []).map((session, index) => {
            if (!session || typeof session !== 'object') return null;
            return {
              ...session,
              id: session.id || ('session_' + (session.timestamp || Date.now()) + '_' + index),
              name: (typeof session.name === 'string' && session.name.trim()) ? session.name.trim() : 'Untitled session',
              timestamp: (typeof session.timestamp === 'number' && !isNaN(session.timestamp)) ? session.timestamp : Date.now(),
              tags: Array.isArray(session.tags) ? session.tags : [],
              tabs: Array.isArray(session.tabs) ? session.tabs.map(t => ({
                title: (t && typeof t.title === 'string' && t.title.trim()) ? t.title.trim() : ((t && t.url) || 'Untitled Tab'),
                url: (t && typeof t.url === 'string') ? t.url : '',
                favIconUrl: (t && typeof t.favIconUrl === 'string') ? t.favIconUrl : ''
              })) : []
            };
          }).filter(Boolean);
          renderSessions();
        }
      }
      if (changes.theme) {
        const newTheme = changes.theme.newValue || 'system';
        if (themeSelect) themeSelect.value = newTheme;
        applyTheme(newTheme);
      }
    });
  }
}

// Generate Default Name in Format: Session-YYYY-MM-DD-HH-MM
function generateDefaultSessionName() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `Session-${yyyy}-${mm}-${dd}-${hh}-${min}`;
}

// Refresh the value inside input field
function refreshDefaultSessionName() {
  sessionNameInput.value = generateDefaultSessionName();
}

// Save Current Window Tabs (automatically cleans blank tabs and duplicate tabs)
function saveCurrentSession() {
  const name = sessionNameInput.value.trim() || generateDefaultSessionName();

  // Query active window tabs
  chrome.tabs.query({ currentWindow: true }, async (tabs) => {
    if (!tabs || tabs.length === 0) {
      showToast("No active tabs found to save.", "danger");
      return;
    }

    const initialCount = tabs.length;
    // Automatically remove blank tabs and duplicate tabs from the session being created
    const cleanedTabs = cleanSessionTabs(tabs, dedupeOnSave);

    if (cleanedTabs.length === 0) {
      showToast("No tabs saved (all open tabs are blank).", "danger");
      return;
    }

    const removedCount = initialCount - cleanedTabs.length;

    const customTags = sessionTagsInput
      ? sessionTagsInput.value
          .split(',')
          .map(t => t.trim().toLowerCase())
          .filter(Boolean)
      : [];

    // Create session object
    const newSession = {
      id: 'session_' + Date.now(),
      name: name,
      timestamp: Date.now(),
      tabs: cleanedTabs,
      tags: [...new Set(customTags)]
    };

    // FIFO Queue Logic
    let prunedCount = 0;
    // If sessions length is equal to or greater than limit, remove oldest (FIFO)
    // We store sessions in chronological order (oldest at index 0, newest pushed to end)
    while (savedSessions.length >= maxSessionsLimit) {
      savedSessions.shift(); // Remove oldest session
      prunedCount++;
    }

    // Add new session to storage
    savedSessions.push(newSession);

    // Save to storage.local
    chrome.storage.local.set({ saved_sessions: savedSessions }, () => {
      renderSessions();
      refreshDefaultSessionName(); // Refresh field for next save
      if (sessionTagsInput) sessionTagsInput.value = '';
      
      if (prunedCount > 0) {
        showToast("Saved! Oldest session deleted to stay within limit.", "success");
      } else if (removedCount > 0) {
        showToast(`Session saved! ${removedCount} duplicate/blank tab(s) removed.`, "success");
      } else {
        showToast("Session saved successfully!", "success");
      }
    });
  });
}

// Check if a URL can be safely restored by extensions
function isRestorableUrl(url) {
  if (isBlankUrl(url)) return false;
  return !/^(chrome|chrome-extension|edge|devtools|about):/i.test(url.trim());
}

// Restore a Session (open all valid URLs in a new window, matching scheduled restore)
function restoreSession(sessionId) {
  const session = savedSessions.find(s => s.id === sessionId);
  if (!session) {
    showToast("Session not found.", "danger");
    return;
  }

  const urls = (session.tabs || [])
    .map(tab => tab.url)
    .filter(isRestorableUrl);

  if (urls.length === 0) {
    showToast("No restorable tabs in this session.", "danger");
    return;
  }

  if (typeof chrome !== 'undefined' && chrome.windows && chrome.windows.create) {
    chrome.windows.create({ url: urls });
  } else if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
    urls.forEach((url) => chrome.tabs.create({ url }));
  }

  showToast(`Restoring ${urls.length} tab${urls.length === 1 ? '' : 's'}...`, "success");
}

// Rename a Single Session
function renameSession(sessionId, newName) {
  const session = savedSessions.find(s => s.id === sessionId);
  if (!session) return false;

  const trimmed = (newName || '').trim();
  if (!trimmed) {
    showToast("Session name cannot be empty.", "danger");
    return false;
  }

  if (session.name === trimmed) {
    renamingSessionId = null;
    renderSessions();
    return true;
  }

  session.name = trimmed;
  renamingSessionId = null;

  chrome.storage.local.set({ saved_sessions: savedSessions }, () => {
    renderSessions();
    showToast(`Renamed to "${trimmed}"`, "success");
  });
  return true;
}

// Delete a Single Session
function deleteSession(sessionId) {
  const sessionIndex = savedSessions.findIndex(s => s.id === sessionId);
  if (sessionIndex === -1) return;
  clearSchedule(sessionId, false);
  expandedSessionIds.delete(sessionId);
  openScheduleSessionIds.delete(sessionId);
  if (renamingSessionId === sessionId) renamingSessionId = null;

  const sessionName = savedSessions[sessionIndex].name;
  savedSessions.splice(sessionIndex, 1);

  chrome.storage.local.set({ saved_sessions: savedSessions }, () => {
    renderSessions();
    showToast(`Deleted "${sessionName}"`, "success");
  });
}

// Delete a single tab from a recorded session
function deleteTabFromSession(sessionId, tabObj) {
  const session = savedSessions.find(s => s.id === sessionId);
  if (!session || !session.tabs) return;

  const idx = session.tabs.indexOf(tabObj);
  if (idx !== -1) {
    session.tabs.splice(idx, 1);
  } else {
    return;
  }

  // If no tabs remain in this recorded session, delete the session
  if (session.tabs.length === 0) {
    deleteSession(sessionId);
    showToast("Session removed (no tabs remaining).", "success");
    return;
  }

  expandedSessionIds.add(sessionId);
  chrome.storage.local.set({ saved_sessions: savedSessions }, () => {
    renderSessions();
    showToast("Tab removed from session.", "success");
  });
}

// Add a tab to a recorded session
function addTabToSession(sessionId, tabToAdd) {
  const session = savedSessions.find(s => s.id === sessionId);
  if (!session) return false;

  let rawUrl = (tabToAdd.url || '').trim();
  if (!rawUrl) {
    showToast("URL cannot be empty.", "danger");
    return false;
  }

  // Prepend https:// if protocol is missing
  if (!/^[a-zA-Z]+:\/\//.test(rawUrl)) {
    rawUrl = 'https://' + rawUrl;
  }

  try {
    new URL(rawUrl);
  } catch (e) {
    showToast("Invalid URL format.", "danger");
    return false;
  }

  if (isBlankUrl(rawUrl)) {
    showToast("Cannot add empty or blank tab.", "danger");
    return false;
  }

  // Check deduplication if enabled
  if (dedupeOnSave) {
    const norm = normalizeUrl(rawUrl);
    const exists = (session.tabs || []).some(t => normalizeUrl(t.url) === norm);
    if (exists) {
      showToast("Tab is already in this session.", "danger");
      return false;
    }
  }

  let finalTitle = (tabToAdd.title || '').trim();
  if (!finalTitle) {
    try {
      finalTitle = new URL(rawUrl).hostname.replace(/^www\./, '') || rawUrl;
    } catch (e) {
      finalTitle = rawUrl;
    }
  }

  const newTab = {
    title: finalTitle,
    url: rawUrl,
    favIconUrl: tabToAdd.favIconUrl || ''
  };

  if (!session.tabs) session.tabs = [];
  session.tabs.push(newTab);

  expandedSessionIds.add(sessionId);
  chrome.storage.local.set({ saved_sessions: savedSessions }, () => {
    renderSessions();
    showToast(`Added "${finalTitle}" to "${session.name}".`, "success");
  });

  return true;
}

// Add the active browser tab to a recorded session
function addActiveTabToSession(sessionId) {
  const session = savedSessions.find(s => s.id === sessionId);
  if (!session) return;

  if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.query) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs || tabs.length === 0) {
        showToast("No active tab found.", "danger");
        return;
      }
      const activeTab = tabs[0];
      if (isBlankUrl(activeTab.url)) {
        showToast("Current tab is empty/blank.", "danger");
        return;
      }
      addTabToSession(sessionId, {
        title: activeTab.title || activeTab.url,
        url: activeTab.url,
        favIconUrl: activeTab.favIconUrl || ''
      });
    });
  } else {
    showToast("Tabs API unavailable.", "danger");
  }
}

function getNextRun(sch) {
  const repeatMinutes = { daily: 1440, weekly: 10080 };
  const step = (repeatMinutes[sch.repeat] || 0) * 60000;
  if (!step || sch.when > Date.now()) return sch.when;
  return sch.when + Math.ceil((Date.now() - sch.when) / step) * step;
}

function setSchedule(sessionId, whenMs, repeat) {
  if (!whenMs || whenMs <= Date.now()) {
    showToast("Pick a future date and time.", "danger");
    return;
  }
  clearSchedule(sessionId, false);

  const sch = { id: 'sch_' + Date.now(), sessionId, when: whenMs, repeat };
  schedules.push(sch);

  const opts = { when: whenMs };
  if (repeat === 'daily') opts.periodInMinutes = 1440;
  if (repeat === 'weekly') opts.periodInMinutes = 10080;
  chrome.alarms.create(sch.id, opts);

  chrome.storage.local.set({ schedules }, () => {
    renderSessions();
    showToast("Restoration scheduled.", "success");
  });
}

function clearSchedule(sessionId, notify = true) {
  schedules.filter(s => s.sessionId === sessionId).forEach(s => chrome.alarms.clear(s.id));
  schedules = schedules.filter(s => s.sessionId !== sessionId);
  chrome.storage.local.set({ schedules }, () => {
    if (notify) {
      renderSessions();
      showToast("Schedule removed.", "success");
    }
  });
}

// ---- Import & Export Helpers ----
function sanitizeFilename(name) {
  const cleaned = String(name || 'session')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || 'session';
}

function getDateStamp() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function buildExportPayload(sessionsArray) {
  return {
    app: 'Session Capsule',
    version: 2,
    exportedAt: Date.now(),
    sessions: sessionsArray
  };
}

function downloadJson(payload, filename) {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportAllSessions() {
  if (savedSessions.length === 0) {
    showToast("No saved sessions to export.", "danger");
    return;
  }
  const filename = `session-capsule-backup-${getDateStamp()}.json`;
  downloadJson(buildExportPayload(savedSessions), filename);
  showToast(`Exported ${savedSessions.length} session${savedSessions.length === 1 ? '' : 's'}.`, "success");
}

function exportSingleSession(sessionId) {
  const session = savedSessions.find(s => s.id === sessionId);
  if (!session) {
    showToast("Session not found.", "danger");
    return;
  }
  const filename = `session-capsule-${sanitizeFilename(session.name)}.json`;
  downloadJson(buildExportPayload([session]), filename);
  showToast(`Exported "${session.name}".`, "success");
}

function normalizeImportedSession(raw, index, existingIds) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!Array.isArray(raw.tabs)) return null;

  const validTabs = raw.tabs
    .map((t) => {
      if (!t || typeof t !== 'object') return null;
      const url = typeof t.url === 'string' ? t.url.trim() : '';
      if (!url || isBlankUrl(url)) return null;
      const title = (typeof t.title === 'string' && t.title.trim()) ? t.title.trim() : url;
      const favIconUrl = typeof t.favIconUrl === 'string' ? t.favIconUrl : '';
      return { title, url, favIconUrl };
    })
    .filter(Boolean);

  if (validTabs.length === 0) return null;

  const timestamp = (typeof raw.timestamp === 'number' && !isNaN(raw.timestamp))
    ? raw.timestamp
    : Date.now() + index;

  let id = (typeof raw.id === 'string' && raw.id.trim()) ? raw.id.trim() : '';
  if (!id || existingIds.has(id)) {
    id = `session_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 7)}`;
  }
  existingIds.add(id);

  const name = (typeof raw.name === 'string' && raw.name.trim())
    ? raw.name.trim()
    : `Imported Session ${index + 1}`;

  const tags = Array.isArray(raw.tags)
    ? [...new Set(raw.tags.filter(t => typeof t === 'string').map(t => t.trim().toLowerCase()).filter(Boolean))]
    : [];

  return { id, name, timestamp, tags, tabs: validTabs };
}

function handleImportFile(event) {
  const input = event.target;
  const file = input && input.files ? input.files[0] : null;
  if (!file) return;

  const reader = new FileReader();
  reader.onerror = () => {
    input.value = '';
    showToast("Failed to read the selected file.", "danger");
  };
  reader.onload = () => {
    input.value = '';
    let parsed;
    try {
      parsed = JSON.parse(String(reader.result || ''));
    } catch (e) {
      showToast("Invalid JSON file.", "danger");
      return;
    }

    let rawList = [];
    if (Array.isArray(parsed)) {
      rawList = parsed;
    } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.sessions)) {
      rawList = parsed.sessions;
    } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.tabs)) {
      rawList = [parsed];
    } else {
      showToast("Unrecognized session file format.", "danger");
      return;
    }

    const existingIds = new Set(savedSessions.map(s => s.id));
    const imported = rawList
      .map((item, idx) => normalizeImportedSession(item, idx, existingIds))
      .filter(Boolean);

    if (imported.length === 0) {
      showToast("No valid sessions found in file.", "danger");
      return;
    }

    const totalAfterImport = savedSessions.length + imported.length;
    const updates = {};

    if (totalAfterImport > maxSessionsLimit) {
      const targetLimit = Math.min(totalAfterImport, 100);
      const willPrune = totalAfterImport > 100 ? totalAfterImport - 100 : 0;
      const msg = willPrune > 0
        ? `Importing ${imported.length} session${imported.length === 1 ? '' : 's'} exceeds the maximum limit of 100. Increase your limit to 100 and prune ${willPrune} oldest session${willPrune === 1 ? '' : 's'}?`
        : `Importing ${imported.length} session${imported.length === 1 ? '' : 's'} exceeds your limit of ${maxSessionsLimit}. Increase your limit to ${targetLimit} to keep all sessions?`;

      if (!confirm(msg)) {
        return;
      }

      maxSessionsLimit = targetLimit;
      if (maxSessionsInput) maxSessionsInput.value = maxSessionsLimit;
      updates.max_sessions = maxSessionsLimit;
    }

    const merged = [...savedSessions, ...imported];
    if (merged.length > maxSessionsLimit) {
      const overflow = merged.length - maxSessionsLimit;
      const removed = merged.splice(0, overflow);
      removed.forEach((s) => {
        clearSchedule(s.id, false);
        expandedSessionIds.delete(s.id);
        openScheduleSessionIds.delete(s.id);
        if (renamingSessionId === s.id) renamingSessionId = null;
      });
    }

    savedSessions = merged;
    updates.saved_sessions = savedSessions;

    chrome.storage.local.set(updates, () => {
      renderSessions();
      settingsPanel.classList.remove('open');
      showToast(`Imported ${imported.length} session${imported.length === 1 ? '' : 's'}!`, "success");
    });
  };

  reader.readAsText(file);
}

// Clear all Saved Sessions
function handleClearAll() {
  if (savedSessions.length === 0) {
    showToast("No sessions to clear.", "danger");
    return;
  }

  const confirmed = confirm("Are you sure you want to permanently delete all saved sessions?");
  if (confirmed) {
    savedSessions = [];
    expandedSessionIds.clear();
    openScheduleSessionIds.clear();
    renamingSessionId = null;
    schedules.forEach(s => chrome.alarms.clear(s.id));
    schedules = [];
    chrome.storage.local.set({ saved_sessions: savedSessions, schedules: [] }, () => {
      renderSessions();
      settingsPanel.classList.remove('open');
      showToast("All saved sessions cleared.", "success");
    });
  }
}

// Handle Max Sessions Setting Update
function handleMaxSessionsChange() {
  let newLimit = parseInt(maxSessionsInput.value, 10);
  
  if (isNaN(newLimit) || newLimit < 1) {
    newLimit = 1;
    maxSessionsInput.value = 1;
  } else if (newLimit > 100) {
    newLimit = 100;
    maxSessionsInput.value = 100;
  }

  // If new limit is lower than current sessions count, ask before pruning
  if (savedSessions.length > newLimit) {
    const overflowCount = savedSessions.length - newLimit;
    const confirmed = confirm(
      `Lowering the limit to ${newLimit} will permanently delete the ${overflowCount} oldest saved session${overflowCount === 1 ? '' : 's'}. Continue?`
    );
    if (!confirmed) {
      maxSessionsInput.value = maxSessionsLimit;
      return;
    }

    maxSessionsLimit = newLimit;
    // Prune oldest sessions (FIFO - oldest are at the beginning of the array)
    const removed = savedSessions.splice(0, overflowCount);
    removed.forEach((s) => {
      clearSchedule(s.id, false);
      expandedSessionIds.delete(s.id);
      openScheduleSessionIds.delete(s.id);
      if (renamingSessionId === s.id) renamingSessionId = null;
    });

    chrome.storage.local.set({ max_sessions: maxSessionsLimit, saved_sessions: savedSessions }, () => {
      renderSessions();
      showToast(`Pruned ${overflowCount} oldest session${overflowCount === 1 ? '' : 's'} to match new limit of ${maxSessionsLimit}.`, "success");
    });
  } else {
    maxSessionsLimit = newLimit;
    chrome.storage.local.set({ max_sessions: maxSessionsLimit });
    showToast(`Maximum limit set to ${maxSessionsLimit} sessions.`, "success");
  }
}

// Check if a URL represents a blank / new tab page
function isBlankUrl(url) {
  if (!url) return true;
  const trimmed = url.trim().toLowerCase().replace(/\/$/, '');
  return (
    trimmed === '' ||
    trimmed === 'about:blank' ||
    trimmed === 'about:newtab' ||
    trimmed === 'chrome://newtab' ||
    trimmed === 'edge://newtab' ||
    trimmed.startsWith('chrome-search://local-ntp')
  );
}

// Clean and deduplicate tabs for a session
function cleanSessionTabs(tabsList, dedupe = true) {
  if (!Array.isArray(tabsList)) return [];
  const seen = new Set();
  const cleaned = [];
  tabsList.forEach((tab) => {
    const url = tab.url || '';
    if (isBlankUrl(url)) return;
    const key = normalizeUrl(url);
    if (!dedupe || !seen.has(key)) {
      seen.add(key);
      cleaned.push({
        title: tab.title && tab.title.trim() ? tab.title : (url || 'Untitled Tab'),
        url: url,
        favIconUrl: tab.favIconUrl || ''
      });
    }
  });
  return cleaned;
}

function normalizeUrl(url) {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.href.replace(/\/$/, '');
  } catch (e) {
    return url;
  }
}

function getDomain(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return host || 'other';
  } catch (e) {
    return 'other';
  }
}

function getAutoTags(session) {
  const counts = {};
  session.tabs.forEach(t => {
    const d = getDomain(t.url);
    counts[d] = (counts[d] || 0) + 1;
  });
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(e => e[0]);
}

function sessionMatches(session, q) {
  if (!q) return true;
  if (session.name.toLowerCase().includes(q)) return true;
  if ((session.tags || []).some(t => t.includes(q))) return true;
  return session.tabs.some(t =>
    (t.title || '').toLowerCase().includes(q) || (t.url || '').toLowerCase().includes(q)
  );
}



// Return locally stored favicon URL only (no third-party network requests)
function getFaviconUrl(url, originalFavicon) {
  if (
    originalFavicon &&
    !originalFavicon.startsWith('chrome://') &&
    !originalFavicon.startsWith('about:') &&
    !originalFavicon.startsWith('edge://')
  ) {
    return originalFavicon;
  }
  return '';
}

// Render Saved Sessions List
function renderSessions() {
  const count = savedSessions.length;
  sessionCountSpan.textContent = count;

  if (count === 0) {
    emptyState.classList.remove('hidden');
    sessionsList.classList.add('hidden');
    return;
  }

  emptyState.classList.add('hidden');
  sessionsList.classList.remove('hidden');

  // Save current scroll positions before re-rendering
  const prevMainScrollTop = appMain ? appMain.scrollTop : 0;
  const detailsScrollMap = new Map();

  // Remember currently expanded session cards and their scroll positions
  document.querySelectorAll('.session-card.expanded').forEach(el => {
    if (el.dataset.id) {
      expandedSessionIds.add(el.dataset.id);
      const details = el.querySelector('.session-card-details');
      if (details) {
        detailsScrollMap.set(el.dataset.id, details.scrollTop);
      }
    }
  });

  // Clear existing items
  sessionsList.innerHTML = '';

  // Render from newest to oldest in the list (view order), 
  // but remember FIFO logic targets index 0 of the savedSessions array.
  // So we reverse for display purposes.
  const displaySessions = [...savedSessions].reverse().filter(s => sessionMatches(s, searchQuery));

  if (displaySessions.length === 0) {
    sessionsList.innerHTML = '<div class="no-results">No matching sessions.</div>';
    return;
  }

  displaySessions.forEach((session) => {
    const card = document.createElement('div');
    card.className = 'session-card';
    card.dataset.id = session.id;
    if (expandedSessionIds.has(session.id)) {
      card.classList.add('expanded');
    }

    // Format Date/Time
    const dateStr = new Date(session.timestamp).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });

    const tabCountText = session.tabs.length === 1 ? '1 tab' : `${session.tabs.length} tabs`;

    const sch = schedules.find(s => s.sessionId === session.id);
    const nextWhen = sch ? getNextRun(sch) : 0;
    const schLabel = sch
      ? new Date(nextWhen).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) +
        (sch.repeat !== 'none' ? ' · ' + sch.repeat : '')
      : '';

    const isRenaming = renamingSessionId === session.id;

    // Card Header
    const cardHeader = document.createElement('div');
    cardHeader.className = 'session-card-header';
    cardHeader.innerHTML = `
      <div class="session-info">
        ${isRenaming ? `
          <form class="rename-form" autocomplete="off">
            <input type="text" class="rename-input" value="${escapeHtml(session.name)}" aria-label="Rename session">
            <button type="submit" class="rename-action-btn rename-save-btn" title="Save name" aria-label="Save name">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
            </button>
            <button type="button" class="rename-action-btn rename-cancel-btn" title="Cancel rename" aria-label="Cancel rename">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          </form>
        ` : `
          <div class="session-name" title="${escapeHtml(session.name)}">${escapeHtml(session.name)}</div>
        `}
        <div class="session-meta">
          <span class="session-date">${dateStr}</span>
          <span class="tab-badge">${tabCountText}</span>
          ${sch ? `<span class="tab-badge">⏰ ${escapeHtml(schLabel)}</span>` : ''}
        </div>
        <div class="tag-row">
          ${(session.tags || []).map(t => `<span class="tag-chip custom">${escapeHtml(t)}</span>`).join('')}
          ${getAutoTags(session).map(t => `<span class="tag-chip">${escapeHtml(t)}</span>`).join('')}
        </div>
      </div>
      <div class="session-actions">
        <button class="action-btn rename-btn" title="Rename Session" aria-label="Rename Session">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 20h9"></path>
            <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
          </svg>
        </button>
        <button class="action-btn add-tab-btn" title="Add Current Tab to Session">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="12" y1="5" x2="12" y2="19"></line>
            <line x1="5" y1="12" x2="19" y2="12"></line>
          </svg>
        </button>
        <button class="action-btn restore-btn" title="Restore Session">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
            <polyline points="15 3 21 3 21 9"></polyline>
            <line x1="10" y1="14" x2="21" y2="3"></line>
          </svg>
        </button>
        <button class="action-btn schedule-btn" title="Schedule Restore">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"></circle>
            <polyline points="12 6 12 12 16 14"></polyline>
          </svg>
        </button>
        <button class="action-btn delete-btn" title="Delete Session">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
          </svg>
        </button>
        <button class="action-btn toggle-details-btn" title="View Tabs">
          <svg class="expand-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="6 9 12 15 18 9"></polyline>
          </svg>
        </button>
      </div>
    `;

    // Wire up inline rename form when active
    if (isRenaming) {
      const renameForm = cardHeader.querySelector('.rename-form');
      const renameInput = renameForm.querySelector('.rename-input');
      const renameCancelBtn = renameForm.querySelector('.rename-cancel-btn');

      renameForm.addEventListener('click', (e) => e.stopPropagation());
      renameForm.addEventListener('submit', (e) => {
        e.preventDefault();
        e.stopPropagation();
        renameSession(session.id, renameInput.value);
      });
      renameCancelBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        renamingSessionId = null;
        renderSessions();
      });
      renameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          renamingSessionId = null;
          renderSessions();
        }
      });

      requestAnimationFrame(() => {
        renameInput.focus();
        renameInput.select();
      });
    }

    // Accordion click toggle
    cardHeader.addEventListener('click', () => {
      const isExpanded = card.classList.contains('expanded');
      
      // Collapse other expanded ones (optional, for accordion cleanliness)
      document.querySelectorAll('.session-card.expanded').forEach(c => {
        if (c !== card) {
          c.classList.remove('expanded');
          if (c.dataset.id) expandedSessionIds.delete(c.dataset.id);
        }
      });
      
      if (isExpanded) {
        card.classList.remove('expanded');
        expandedSessionIds.delete(session.id);
      } else {
        card.classList.add('expanded');
        expandedSessionIds.add(session.id);
      }
    });

    // Wire up buttons
    const sessionActions = cardHeader.querySelector('.session-actions');
    sessionActions.addEventListener('click', (e) => {
      e.stopPropagation();
    });

    cardHeader.querySelector('.rename-btn').addEventListener('click', () => {
      renamingSessionId = renamingSessionId === session.id ? null : session.id;
      renderSessions();
    });
    cardHeader.querySelector('.add-tab-btn').addEventListener('click', () => addActiveTabToSession(session.id));
    cardHeader.querySelector('.restore-btn').addEventListener('click', () => restoreSession(session.id));
    cardHeader.querySelector('.delete-btn').addEventListener('click', () => deleteSession(session.id));
    cardHeader.querySelector('.toggle-details-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      cardHeader.click();
    });

    // Schedule Panel
    const schedulePanel = document.createElement('div');
    schedulePanel.className = 'schedule-panel' + (openScheduleSessionIds.has(session.id) ? '' : ' hidden');
    schedulePanel.innerHTML = `
      <input type="datetime-local" class="sch-when" aria-label="Schedule restoration date and time">
      <select class="sch-repeat" aria-label="Schedule recurrence">
        <option value="none">Once</option>
        <option value="daily">Daily</option>
        <option value="weekly">Weekly</option>
      </select>
      <button class="btn primary-btn sch-set">Set</button>
      ${sch ? '<button class="btn secondary-btn sch-clear">Remove</button>' : ''}
    `;

    // Populate existing or default schedule values
    const whenInput = schedulePanel.querySelector('.sch-when');
    const repeatSelect = schedulePanel.querySelector('.sch-repeat');
    if (sch) {
      const schTime = getNextRun(sch);
      const localIso = new Date(schTime - (new Date().getTimezoneOffset() * 60000)).toISOString().slice(0, 16);
      whenInput.value = localIso;
      repeatSelect.value = sch.repeat || 'none';
    } else {
      const defaultTime = Date.now() + 3600000;
      const localIso = new Date(defaultTime - (new Date().getTimezoneOffset() * 60000)).toISOString().slice(0, 16);
      whenInput.value = localIso;
    }

    cardHeader.querySelector('.schedule-btn').addEventListener('click', () => {
      const willOpen = schedulePanel.classList.contains('hidden');
      schedulePanel.classList.toggle('hidden');
      if (willOpen) {
        openScheduleSessionIds.add(session.id);
      } else {
        openScheduleSessionIds.delete(session.id);
      }
    });
    schedulePanel.querySelector('.sch-set').addEventListener('click', () => {
      const v = schedulePanel.querySelector('.sch-when').value;
      setSchedule(session.id, v ? new Date(v).getTime() : 0, schedulePanel.querySelector('.sch-repeat').value);
    });
    const clearBtn = schedulePanel.querySelector('.sch-clear');
    if (clearBtn) clearBtn.addEventListener('click', () => clearSchedule(session.id));

    // Session Details Accordion
    const cardDetails = document.createElement('div');
    cardDetails.className = 'session-card-details';
    if (expandedSessionIds.has(session.id)) {
      cardDetails.style.transition = 'none';
    }
    
    const tabList = document.createElement('ul');
    tabList.className = 'tab-list';

    let lastDomain = null;
    [...session.tabs]
      .sort((a, b) => getDomain(a.url).localeCompare(getDomain(b.url)))
      .forEach((tab) => {
      const domain = getDomain(tab.url);
      if (domain !== lastDomain) {
        const header = document.createElement('li');
        header.className = 'domain-header';
        header.textContent = domain;
        tabList.appendChild(header);
        lastDomain = domain;
      }
      const tabItem = document.createElement('li');
      tabItem.className = 'tab-item-row';
      const faviconUrl = getFaviconUrl(tab.url, tab.favIconUrl);

      const a = document.createElement('a');
      a.className = 'tab-item';
      a.href = '#';
      a.title = tab.title + '\n' + tab.url;
      
      const faviconDiv = document.createElement('div');
      faviconDiv.className = 'tab-favicon';
      
      const fallbackSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:12px;height:12px;color:var(--text-tertiary)"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>`;

      if (faviconUrl) {
        const img = document.createElement('img');
        img.src = faviconUrl;
        img.alt = '';
        img.addEventListener('error', () => {
          img.style.display = 'none';
          faviconDiv.innerHTML = fallbackSvg;
        });
        faviconDiv.appendChild(img);
      } else {
        faviconDiv.innerHTML = fallbackSvg;
      }

      const titleSpan = document.createElement('span');
      titleSpan.className = 'tab-title';
      titleSpan.textContent = tab.title;

      a.appendChild(faviconDiv);
      a.appendChild(titleSpan);

      // Clicking a tab inside details opens just that tab
      a.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        chrome.tabs.create({ url: tab.url });
        showToast("Opening tab...", "success");
      });

      // Small cross button to delete this tab from the recorded session
      const deleteTabBtn = document.createElement('button');
      deleteTabBtn.className = 'tab-delete-btn';
      deleteTabBtn.title = 'Remove tab from session';
      deleteTabBtn.setAttribute('aria-label', 'Remove tab from session');
      deleteTabBtn.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18"></line>
          <line x1="6" y1="6" x2="18" y2="18"></line>
        </svg>
      `;
      deleteTabBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        deleteTabFromSession(session.id, tab);
      });

      tabItem.appendChild(a);
      tabItem.appendChild(deleteTabBtn);
      tabList.appendChild(tabItem);
    });

    // Add Tab Container inside Accordion Details
    const addTabContainer = document.createElement('div');
    addTabContainer.className = 'session-add-tab-container';
    addTabContainer.innerHTML = `
      <div class="add-tab-bar">
        <button class="add-tab-action-btn add-current-tab-btn" title="Add active browser tab to this session">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="12" y1="5" x2="12" y2="19"></line>
            <line x1="5" y1="12" x2="19" y2="12"></line>
          </svg>
          <span>Add Current Tab</span>
        </button>
        <button class="add-tab-action-btn toggle-custom-url-btn" title="Add tab by entering a URL">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
          </svg>
          <span>Add URL</span>
        </button>
        <button class="add-tab-action-btn export-session-btn" title="Export this session as JSON">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
            <polyline points="7 10 12 15 17 10"></polyline>
            <line x1="12" y1="15" x2="12" y2="3"></line>
          </svg>
          <span>Export</span>
        </button>
      </div>
      <form class="custom-url-form hidden" autocomplete="off">
        <div class="custom-url-inputs">
          <input type="text" class="custom-url-input" placeholder="https://example.com" aria-label="Tab URL" required>
          <input type="text" class="custom-title-input" placeholder="Page Title (optional)" aria-label="Tab Title">
        </div>
        <div class="custom-url-actions">
          <button type="submit" class="btn primary-btn add-url-submit-btn">Add</button>
          <button type="button" class="btn secondary-btn cancel-url-btn">Cancel</button>
        </div>
      </form>
    `;

    addTabContainer.querySelector('.add-current-tab-btn').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      addActiveTabToSession(session.id);
    });

    addTabContainer.querySelector('.export-session-btn').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      exportSingleSession(session.id);
    });

    const customUrlForm = addTabContainer.querySelector('.custom-url-form');
    const toggleCustomBtn = addTabContainer.querySelector('.toggle-custom-url-btn');
    const urlInput = customUrlForm.querySelector('.custom-url-input');
    const titleInput = customUrlForm.querySelector('.custom-title-input');
    const cancelBtn = customUrlForm.querySelector('.cancel-url-btn');

    toggleCustomBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const isHidden = customUrlForm.classList.contains('hidden');
      customUrlForm.classList.toggle('hidden');
      if (isHidden) {
        urlInput.focus();
      }
    });

    cancelBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      customUrlForm.reset();
      customUrlForm.classList.add('hidden');
    });

    customUrlForm.addEventListener('click', (e) => {
      e.stopPropagation();
    });

    customUrlForm.addEventListener('submit', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const urlVal = urlInput.value.trim();
      const titleVal = titleInput.value.trim();
      if (!urlVal) return;
      const success = addTabToSession(session.id, { url: urlVal, title: titleVal });
      if (success) {
        customUrlForm.reset();
        customUrlForm.classList.add('hidden');
      }
    });

    cardDetails.appendChild(tabList);
    cardDetails.appendChild(addTabContainer);
    card.appendChild(cardHeader);
    card.appendChild(schedulePanel);
    card.appendChild(cardDetails);
    sessionsList.appendChild(card);
  });

  // Restore scroll positions for .app-main and each expanded .session-card-details
  const restoreScrollPositions = () => {
    if (appMain) {
      const maxMainScroll = Math.max(0, appMain.scrollHeight - appMain.clientHeight);
      appMain.scrollTop = Math.min(prevMainScrollTop, maxMainScroll);
    }
    detailsScrollMap.forEach((savedScrollTop, sid) => {
      const card = sessionsList.querySelector(`.session-card[data-id="${CSS.escape(sid)}"]`);
      if (card) {
        const details = card.querySelector('.session-card-details');
        if (details) {
          const maxScroll = Math.max(0, details.scrollHeight - details.clientHeight);
          details.scrollTop = Math.min(savedScrollTop, maxScroll);
        }
      }
    });
  };

  // Restore immediately before paint
  restoreScrollPositions();
  // Also restore in requestAnimationFrame to ensure accurate clamping after layout calculations
  requestAnimationFrame(() => {
    restoreScrollPositions();
    sessionsList.querySelectorAll('.session-card.expanded .session-card-details').forEach(details => {
      details.style.transition = '';
    });
  });
}

// Escape HTML utility to prevent XSS injection from tab titles/names
function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// Floating Toast Notification Manager (Anti-Spam / Deduplication)
let activeToast = null;
let toastDismissTimeout = null;
let toastRepeatCount = 1;

function showToast(message, type = 'success') {
  if (!toastContainer) return;

  // If the same message and type is already active, increment counter and reset timer
  if (activeToast && activeToast.dataset.message === message && activeToast.dataset.type === type) {
    toastRepeatCount++;
    const textSpan = activeToast.querySelector('.toast-message');
    if (textSpan) {
      textSpan.textContent = `${message} (×${toastRepeatCount})`;
    }

    // Trigger subtle bump animation for immediate visual feedback
    activeToast.classList.remove('toast-bump');
    void activeToast.offsetWidth; // force reflow
    activeToast.classList.add('toast-bump');

    // Reset auto-dismiss timer
    if (toastDismissTimeout) clearTimeout(toastDismissTimeout);
    toastDismissTimeout = setTimeout(() => dismissToast(activeToast), 2200);
    return;
  }

  // If a different toast is currently showing, remove immediately to avoid piling
  if (activeToast) {
    dismissToast(activeToast, true);
  }

  // Clear any existing toasts in container to ensure no piling
  Array.from(toastContainer.children).forEach(el => el.remove());

  toastRepeatCount = 1;
  const toast = document.createElement('div');
  toast.className = `toast ${type === 'danger' ? 'toast-danger' : ''}`;
  toast.dataset.message = message;
  toast.dataset.type = type;

  toast.innerHTML = `
    <span class="toast-message">${escapeHtml(message)}</span>
    <button class="toast-close" aria-label="Close Notification">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="6" x2="6" y2="18"></line>
        <line x1="6" y1="6" x2="18" y2="18"></line>
      </svg>
    </button>
  `;

  activeToast = toast;

  // Close toast on button click
  toast.querySelector('.toast-close').addEventListener('click', () => {
    dismissToast(toast);
  });

  // Pause dismiss on hover
  toast.addEventListener('mouseenter', () => {
    if (toastDismissTimeout) clearTimeout(toastDismissTimeout);
  });
  toast.addEventListener('mouseleave', () => {
    if (activeToast === toast) {
      toastDismissTimeout = setTimeout(() => dismissToast(toast), 1800);
    }
  });

  // Auto remove toast after 2.2 seconds
  toastDismissTimeout = setTimeout(() => {
    dismissToast(toast);
  }, 2200);

  toastContainer.appendChild(toast);
}

function dismissToast(toast, immediate = false) {
  if (toastDismissTimeout) {
    clearTimeout(toastDismissTimeout);
    toastDismissTimeout = null;
  }
  if (activeToast === toast) {
    activeToast = null;
    toastRepeatCount = 1;
  }
  if (immediate) {
    toast.remove();
  } else {
    toast.classList.add('fade-out');
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
    // Safety fallback if animationend doesn't fire
    setTimeout(() => {
      if (toast.parentNode) toast.remove();
    }, 250);
  }
}
