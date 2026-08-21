import { expect, test, type Page } from '@playwright/test';

/**
 * 접근성과 반응형 회귀 검사.
 *
 * 새 의존성을 추가하지 않기 위해 필요한 규칙만 직접 구현했습니다. 여기서 확인하는 항목은
 * 사람이 손으로 반복 확인하기 가장 쉬운 종류의 실수들입니다.
 */
const preview = (surface: string, scenario: string): string =>
  `http://127.0.0.1:4180/preview.html?surface=${surface}&scenario=${scenario}&tabId=1`;

/** 미리보기 하니스의 컨트롤은 검사 대상이 아니므로 제외합니다. */
const ignore = '#preview-bar';

async function open(page: Page, surface: string, scenario = 'typical'): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('404')) errors.push(message.text());
  });
  await page.goto(preview(surface, scenario), { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  return errors;
}

function luminance([r, g, b]: number[]): number {
  const channel = (value: number): number => {
    const scaled = value / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(foreground: number[], background: number[]): number {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

interface TextSample {
  text: string;
  color: number[];
  background: number[];
  fontSize: number;
  fontWeight: number;
  className: string;
}

/**
 * 페이지 안에서 실행되어 화면에 실제로 그려진 텍스트의 색과 배경을 모읍니다.
 * 화면 밖으로 스크롤된 요소도 포함하며, 표본 수에 상한을 두지 않습니다.
 */
function collectTextSamples(skip: string): TextSample[] {
  const parse = (value: string): number[] =>
    (value.match(/\d+(\.\d+)?/g) ?? ['0', '0', '0']).slice(0, 3).map(Number);
  const backgroundOf = (element: Element): number[] => {
    let node: Element | null = element;
    while (node) {
      const background = getComputedStyle(node).backgroundColor;
      if (background && !background.includes('rgba(0, 0, 0, 0)')) return parse(background);
      node = node.parentElement;
    }
    return parse(getComputedStyle(document.body).backgroundColor);
  };
  const root = document.querySelector('#root') ?? document.body;
  return [...root.querySelectorAll('p, span, strong, small, li, dd, dt, h1, h2, h3, button')]
    .filter((element) => !element.closest(skip))
    .filter((element) => element.children.length === 0 && element.textContent?.trim())
    .filter((element) => {
      const box = element.getBoundingClientRect();
      return box.width > 0 && box.height > 0;
    })
    .map((element) => {
      const style = getComputedStyle(element);
      return {
        text: (element.textContent ?? '').trim().slice(0, 24),
        color: parse(style.color),
        background: backgroundOf(element),
        fontSize: parseFloat(style.fontSize),
        fontWeight: Number(style.fontWeight) || 400,
        className: element.className.toString().slice(0, 40),
      };
    });
}

/** WCAG 2.2 AA: 본문 4.5:1, 큰 텍스트(24px 이상 또는 18.66px 이상 굵게) 3:1 */
function failingContrast(samples: TextSample[]): string[] {
  return samples
    .map((sample) => ({ ...sample, ratio: contrast(sample.color, sample.background) }))
    .filter((sample) => {
      const large = sample.fontSize >= 24 || (sample.fontSize >= 18.66 && sample.fontWeight >= 700);
      return sample.ratio < (large ? 3 : 4.5) - 0.05;
    })
    .map((sample) => `${sample.className} "${sample.text}" ${sample.ratio.toFixed(2)}:1`);
}

test.describe('접근성', () => {
  for (const surface of ['panel', 'popup', 'results']) {
    test(`${surface}: 모든 대화형 요소에 접근 가능한 이름이 있다`, async ({ page }) => {
      const errors = await open(page, surface);
      expect(errors, `콘솔 오류: ${errors.join(' | ')}`).toEqual([]);
      const unnamed = await page.evaluate((skip) => {
        const root = document.querySelector('#root') ?? document.body;
        return [...root.querySelectorAll('button, a[href], select, input')]
          .filter((element) => !element.closest(skip))
          .filter((element) => {
            if (element instanceof HTMLInputElement && element.type === 'radio') {
              const label = element.id && document.querySelector(`label[for="${element.id}"]`);
              return !label && !element.closest('label') && !element.getAttribute('aria-label');
            }
            const describedBy = element.getAttribute('aria-labelledby');
            const candidates = [
              element.getAttribute('aria-label'),
              element.getAttribute('title'),
              describedBy ? document.getElementById(describedBy)?.textContent : null,
              element.id ? document.querySelector(`label[for="${element.id}"]`)?.textContent : null,
              element.closest('label')?.textContent,
              element.textContent,
            ];
            return !candidates.some((candidate) => candidate?.trim());
          })
          .map((element) => `${element.tagName.toLowerCase()}.${element.className}`)
          .slice(0, 6);
      }, ignore);
      expect(unnamed, `이름 없는 요소: ${unnamed.join(', ')}`).toEqual([]);
    });

    test(`${surface}: 본문 텍스트 대비가 4.5:1 이상이다`, async ({ page }) => {
      // 세로로 긴 창을 써서 접혀 있던 영역까지 한 번에 표본에 넣습니다.
      await page.setViewportSize({ width: 1280, height: 2600 });
      await open(page, surface);
      const samples = await page.evaluate(collectTextSamples, ignore);
      // 팝업은 화면이 작아 표본 수가 적습니다. 표본이 0이면 검사가 무의미하므로 하한만 둡니다.
      expect(samples.length).toBeGreaterThan(surface === 'popup' ? 15 : 40);
      expect(failingContrast(samples), '대비가 부족한 텍스트가 있습니다').toEqual([]);
    });
  }

  test('패널: 키보드만으로 목록을 열고 상세 패널을 닫을 수 있다', async ({ page }) => {
    await open(page, 'panel');
    await page.keyboard.press('Tab');
    await expect(page.locator('.skip-link')).toBeFocused();

    await page.keyboard.press('2');
    await expect(page.locator('.finding-list button').first()).toBeVisible();

    await page.keyboard.press('j');
    const drawer = page.locator('.drawer');
    await expect(drawer).toBeVisible();
    expect(
      await page.evaluate(() =>
        document.querySelector('.drawer')?.contains(document.activeElement),
      ),
    ).toBe(true);

    // 초점이 서랍 밖으로 빠져나가지 않아야 합니다.
    for (let index = 0; index < 25; index += 1) await page.keyboard.press('Tab');
    expect(
      await page.evaluate(() =>
        document.querySelector('.drawer')?.contains(document.activeElement),
      ),
    ).toBe(true);

    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
  });

  test('패널: 대화 상자가 초점을 가두고 Escape로 닫힌다', async ({ page }) => {
    await open(page, 'panel');
    await page.locator('.sd-menu').last().locator('button').first().click();
    await page.getByRole('menuitem', { name: /키보드 단축키/ }).click();
    const dialog = page.locator('[role="dialog"]');
    await expect(dialog).toBeVisible();
    expect(
      await page.evaluate(() =>
        document.querySelector('[role="dialog"]')?.contains(document.activeElement),
      ),
    ).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  /**
   * 처음 화면에 보이지 않는 표면도 검사합니다.
   * 서랍·대화 상자·상세 패널은 열어야만 그려지므로 별도로 열고 표본을 모읍니다.
   */
  test('패널: 열어야 보이는 화면(상세 서랍·대화 상자·통신 상세)도 대비를 만족한다', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 1400 });
    await open(page, 'panel');

    await page.keyboard.press('2');
    await page.locator('.finding-list button').first().click();
    await expect(page.locator('.drawer')).toBeVisible();
    // 서랍 안의 접힌 기술 정보까지 펼쳐서 확인합니다.
    await page.evaluate(() =>
      document.querySelectorAll<HTMLDetailsElement>('.drawer details').forEach((node) => {
        node.open = true;
      }),
    );
    const drawer = await page.evaluate(collectTextSamples, ignore);
    expect(drawer.length).toBeGreaterThan(20);
    expect(failingContrast(drawer), '상세 서랍의 대비가 부족합니다').toEqual([]);
    await page.keyboard.press('Escape');

    await page.locator('.sd-menu').last().locator('button').first().click();
    await page.getByRole('menuitem', { name: /키보드 단축키/ }).click();
    await expect(page.locator('[role="dialog"]')).toBeVisible();
    const dialog = await page.evaluate(collectTextSamples, ignore);
    expect(failingContrast(dialog), '대화 상자의 대비가 부족합니다').toEqual([]);
    await page.keyboard.press('Escape');

    await page.keyboard.press('4');
    await page.locator('.network-row').first().click();
    await expect(page.locator('.network-detail')).toBeVisible();
    const network = await page.evaluate(collectTextSamples, ignore);
    expect(failingContrast(network), '통신 상세의 대비가 부족합니다').toEqual([]);
  });

  test('패널: 설정과 기록 화면의 접힌 영역도 대비를 만족한다', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 2600 });
    await open(page, 'panel');
    for (const key of ['5', '6', '7']) {
      await page.keyboard.press(key);
      await page.waitForTimeout(300);
      // 고급 설정처럼 접혀 있는 영역을 모두 펼칩니다.
      await page.evaluate(() =>
        document.querySelectorAll<HTMLDetailsElement>('details').forEach((node) => {
          node.open = true;
        }),
      );
      await page.waitForTimeout(200);
      const samples = await page.evaluate(collectTextSamples, ignore);
      expect(samples.length).toBeGreaterThan(10);
      expect(failingContrast(samples), `${key}번 화면의 대비가 부족합니다`).toEqual([]);
    }
  });

  test('결과 페이지: 모두 펼친 상태에서도 대비를 만족한다', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 2600 });
    await open(page, 'results');
    await page.getByRole('button', { name: '모두 펼치기' }).click();
    await page.waitForTimeout(400);
    const samples = await page.evaluate(collectTextSamples, ignore);
    expect(samples.length).toBeGreaterThan(80);
    expect(failingContrast(samples), '결과 페이지의 대비가 부족합니다').toEqual([]);
  });

  test('패널: 검사 기록 화면도 키보드로 도달하고 비교 결과를 보여 준다', async ({ page }) => {
    await open(page, 'panel');
    await page.keyboard.press('6');
    await expect(page.locator('.history-view')).toBeVisible();
    await expect(page.locator('.history-delta article')).toHaveCount(5);
  });

  test('결과 페이지: 제목 구조가 h1에서 시작해 단계를 건너뛰지 않는다', async ({ page }) => {
    await open(page, 'results');
    const levels = await page.evaluate(() =>
      [...document.querySelectorAll('#root h1, #root h2, #root h3')].map((heading) =>
        Number(heading.tagName.slice(1)),
      ),
    );
    expect(levels[0]).toBe(1);
    for (let index = 1; index < levels.length; index += 1)
      expect(levels[index] - levels[index - 1]).toBeLessThanOrEqual(1);
  });
});

test.describe('어두운 테마 접근성', () => {
  test.use({ colorScheme: 'dark' });

  for (const surface of ['panel', 'results']) {
    test(`${surface}: 어두운 테마에서도 본문 대비가 4.5:1 이상이다`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 2600 });
      await open(page, surface);
      // 어두운 테마가 실제로 적용됐는지 먼저 확인합니다.
      const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(background).not.toBe('rgb(255, 255, 255)');
      await page.evaluate(() =>
        document.querySelectorAll<HTMLDetailsElement>('details').forEach((node) => {
          node.open = true;
        }),
      );
      const samples = await page.evaluate(collectTextSamples, ignore);
      // 팝업은 화면이 작아 표본 수가 적습니다. 표본이 0이면 검사가 무의미하므로 하한만 둡니다.
      expect(samples.length).toBeGreaterThan(surface === 'popup' ? 15 : 40);
      expect(failingContrast(samples), '대비가 부족한 텍스트가 있습니다').toEqual([]);
    });
  }
});

test.describe('반응형', () => {
  const widths = [320, 480, 768, 1280];
  const cases: Array<[string, string]> = [
    ['panel', 'typical'],
    ['panel', 'massive'],
    ['panel', 'nopermission'],
    ['popup', 'typical'],
    ['results', 'baseline'],
  ];

  for (const [surface, scenario] of cases)
    for (const width of widths)
      test(`${surface}/${scenario} ${width}px에서 가로 스크롤이 생기지 않는다`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        const errors = await open(page, surface, scenario);
        expect(errors, `콘솔 오류: ${errors.join(' | ')}`).toEqual([]);
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        expect(
          overflow.scrollWidth,
          `${overflow.scrollWidth}px가 화면 폭 ${overflow.clientWidth}px를 넘습니다`,
        ).toBeLessThanOrEqual(overflow.clientWidth + 2);
      });
});
