# MeetSpan 发布流程

- 每轮网页改动完成后，运行 `npm test` 和 `npm run check:size`。只提交本轮已验证的改动，保留工作区内其他人的修改。
- 检查通过后自动推送到 `origin/main`，由已有的 GitHub Pages 工作流发布。等待对应提交部署成功，检查 https://meetspan.app/ 和 https://meetspan.app/zh/ 以及本轮涉及的页面，再继续下一轮。
- 如果检查或部署失败，先排查原因并复测。汇报时区分线上网页版、本机预览和 iOS 模拟器版本。
