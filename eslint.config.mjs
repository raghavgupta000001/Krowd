import js from '@eslint/js'
import ts from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'
import web from './apps/web/eslint.config.js'

export default defineConfig([
  globalIgnores(['**/dist/**', '**/node_modules/**', '**/*.cjs']),
  { files: ['**/*.{ts,tsx}'], extends: [js.configs.recommended, ...ts.configs.recommended] },
  ...web,
])
