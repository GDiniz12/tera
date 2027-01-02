import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopAPI } from '../shared/types'
const api: DesktopAPI = {
  call: (operation, input) => ipcRenderer.invoke('tera:call', operation, input),
  onChange: (callback) => {
    const listener = (_event: unknown, value: Parameters<typeof callback>[0]) => callback(value)
    ipcRenderer.on('tera:change', listener)
    return () => ipcRenderer.removeListener('tera:change', listener)
  },
  onTerminalEvent: (callback) => {
    const listener = (_event: unknown, value: Parameters<typeof callback>[0]) => callback(value)
    ipcRenderer.on('tera:terminal', listener)
    return () => ipcRenderer.removeListener('tera:terminal', listener)
  },
  onSpeechEvent: (callback) => {
    const listener = (_event: unknown, value: Parameters<typeof callback>[0]) => callback(value)
    ipcRenderer.on('tera:speech', listener)
    return () => ipcRenderer.removeListener('tera:speech', listener)
  },
  onNotification: (callback) => {
    const listener = (_event: unknown, value: Parameters<typeof callback>[0]) => callback(value)
    ipcRenderer.on('tera:notification', listener)
    return () => ipcRenderer.removeListener('tera:notification', listener)
  },
  onNotificationOpen: (callback) => {
    const listener = (_event: unknown, value: Parameters<typeof callback>[0]) => callback(value)
    ipcRenderer.on('tera:notification-open', listener)
    return () => ipcRenderer.removeListener('tera:notification-open', listener)
  },
  onBotEvent: (callback) => {
    const listener = (_event: unknown, value: Parameters<typeof callback>[0]) => callback(value)
    ipcRenderer.on('tera:bot-event', listener)
    return () => ipcRenderer.removeListener('tera:bot-event', listener)
  },
  onCloseRequested: (callback) => {
    const listener = () => callback()
    ipcRenderer.on('tera:close-requested', listener)
    return () => ipcRenderer.removeListener('tera:close-requested', listener)
  },
  confirmClose: () => ipcRenderer.send('tera:confirm-close'),
}
contextBridge.exposeInMainWorld('tera', api)
