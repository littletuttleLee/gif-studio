# GIF Studio — 螢幕錄影與 GIF 剪輯室

純前端、零上傳的螢幕錄影與影片轉 GIF 剪輯工具。所有影格擷取、裁切、風格化與 GIF 編碼皆在瀏覽器本地完成，保護隱私並提供即時預覽體驗。

## 主要功能

- **螢幕錄影與影片匯入**：直接透過瀏覽器錄製螢幕畫面，或拖放本地影片檔（MP4 / WebM 等）開始編輯。
- **時間軸精準剪輯**：支援起訖點修剪（Trim）、多段中間刪剪（Cut）、倍速調整、播放循環模式（正向 / 往返 Ping-Pong / 倒放）與尾幀停頓（End Freeze）。
- **畫面裁切與美框樣式**：自由裁切畫面區域，並可加上漸層／純色／透明背景、內距、圓角與多段陰影效果。
- **高品質 GIF 編碼與預設集**：內建 `gifenc` 編碼器與 Web Worker 非同步處理，支援 FPS、輸出寬度、色盤上限（32–256 色）與抖動演算法（無 / Floyd-Steinberg / Bayer），並提供高畫質、GitHub、Discord、極小檔案等快速預設。
- **即時輸出預覽與下載**：檢視輸出檔案大小、影格數與封面預覽，一鍵下載 GIF 或封面 PNG。

## 技術棧

- React 19 + TypeScript + Vite 6
- Tailwind CSS v4（`@tailwindcss/vite`）
- `lucide-react` 圖示庫
- `gifenc` GIF 編碼引擎
- Vitest 單元測試

## 開發與建置指令

```bash
# 安裝相依套件
npm install

# 啟動開發伺服器
npm run dev

# 執行單元測試
npm test

# 型別檢查與正式建置
npm run build

# 預覽建置結果
npm run preview
```
