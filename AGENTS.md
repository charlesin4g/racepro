# Repository-specific instructions

- This project publishes to `origin/main`. Merge completed work into the local `main` branch and push to `origin/main`.
- Do not use `origin/master` as this project's publication target, even if a local or remote `master` branch exists.
- `frontend/` 是 PC 端 Web 页面：修改任何页面时不考虑移动端适配或响应式（不因移动端新增断点或调整布局）。移动端体验由 `mobile/` 专属页面单独实现；仅处理移动端问题时才查看/修改 `mobile/`。
