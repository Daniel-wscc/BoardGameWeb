# BoardGameWeb

BoardGameWeb 是一款簡單的網頁遊戲，目前收錄一款經典陣營類桌遊，最大可同時10位玩家同時遊玩。

## DEMO網頁

- https://bgweb.online/

## 技術細節

- **前端：** 使用 JavaScript、HTML 和 CSS 開發。
- **後端：** 使用 Node.js、 Express、 WebSocket 技術。


## 截圖

![image](https://github.com/Daniel-wscc/Daniel-wscc/blob/main/BGWeb/BGWeb%2001.png)
![image](https://github.com/Daniel-wscc/Daniel-wscc/blob/main/BGWeb/BGWeb%2002.png)


## 部署更新

```powershell
# 正式環境：board-game，3011 埠
npx nx run board-game-web:deploy --configuration=production

# 測試環境：board-game-test，3010 埠
npx nx run board-game-web:deploy --configuration=development
```

正式與測試各自取代自己的服務容器。容器名稱交由 Compose 按專案產生，不設定共用的 container_name。
部署先上傳並建置映像，成功後執行 up -d --force-recreate。建置前不再 down，建置失敗時既有容器仍運行。
切換會短暫重啟，記憶體中的進行中對局不會保留。

現有 board_game_web 容器歸屬 board-game-test，因此由測試部署接手重建；正式部署不會移除它。
