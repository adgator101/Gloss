import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

export async function accessibilityIssues(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  return result.violations.flatMap((rule) =>
    rule.nodes.map((node) => ({
      id: rule.id,
      target: node.target,
      problem: node.failureSummary,
    })),
  );
}
