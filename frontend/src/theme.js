import { theme } from 'antd'

const BASE_TOKEN = {
  colorPrimary:   '#0052cc',
  colorSuccess:   '#00b96b',
  colorWarning:   '#fa8c16',
  colorError:     '#f5222d',
  colorInfo:      '#0052cc',
  borderRadius:   8,
  fontFamily:     "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  fontSize:       13,
  wireframe:      false,
}

const BASE_COMPONENTS = {
  Card:   { paddingLG: 20, borderRadiusLG: 10 },
  Button: { borderRadius: 8, controlHeight: 36, fontWeight: 500 },
  Input:  { controlHeight: 36, borderRadius: 8 },
  Select: { controlHeight: 36, borderRadius: 8 },
  Form:   { labelFontSize: 12 },
  Table:  { borderRadius: 10 },
  Modal:  { borderRadiusLG: 12 },
}

export function getTheme(dark) {
  if (dark) {
    return {
      algorithm: theme.darkAlgorithm,
      token: {
        ...BASE_TOKEN,
        colorPrimary:       '#4096ff',
        colorBgContainer:   '#1f1f23',
        colorBgLayout:      '#111113',
        colorBgElevated:    '#28282e',
        colorBorder:        '#34343a',
        colorBorderSecondary: '#28282e',
        colorTextSecondary: '#a0a0a8',
      },
      components: {
        ...BASE_COMPONENTS,
        Layout: { siderBg: '#0d0d0f', headerBg: '#17171a', bodyBg: '#111113' },
        Menu: {
          darkItemBg:           'transparent',
          darkItemSelectedBg:   'rgba(64,150,255,0.15)',
          darkItemSelectedColor:'#4096ff',
          darkItemHoverBg:      'rgba(255,255,255,0.06)',
          darkSubMenuItemBg:    'transparent',
          itemBorderRadius:     8,
        },
        Table: {
          ...BASE_COMPONENTS.Table,
          headerBg:    '#1f1f23',
          borderColor: '#34343a',
          rowHoverBg:  'rgba(64,150,255,0.08)',
        },
      },
    }
  }
  return {
    algorithm: theme.defaultAlgorithm,
    token: {
      ...BASE_TOKEN,
      colorBgContainer:   '#ffffff',
      colorBgLayout:      '#f0f2f5',
      colorBgElevated:    '#ffffff',
      colorBorder:        '#e5e6eb',
      colorBorderSecondary: '#f0f0f0',
      colorTextSecondary: '#52556a',
    },
    components: {
      ...BASE_COMPONENTS,
      Layout: { siderBg: '#001529', headerBg: '#fff', bodyBg: '#f0f2f5' },
      Menu: {
        darkItemBg:           'transparent',
        darkItemSelectedBg:   'rgba(255,255,255,0.12)',
        darkItemSelectedColor:'#fff',
        darkItemHoverBg:      'rgba(255,255,255,0.06)',
        darkSubMenuItemBg:    'transparent',
        itemBorderRadius:     8,
      },
      Table: {
        ...BASE_COMPONENTS.Table,
        headerBg:    '#fafafa',
        borderColor: '#f0f0f0',
        rowHoverBg:  '#e6f0ff',
      },
    },
  }
}
