// The globals the JavaScript app's index.html puts on the page before its code runs: React and
// ReactDOM as script tags, ECharts and KaTeX likewise. The copied components read them as
// globals, so this module is imported first and a module that follows finds them in place.

import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as echarts from 'echarts';
import 'echarts-gl/lib/component/grid3D.js';
import 'echarts-gl/lib/chart/surface.js';
import 'echarts-gl/lib/chart/line3D.js';
import katex from 'katex';

declare global {
    interface Window {
        React: typeof React;
        ReactDOM: typeof ReactDOM;
        echarts: typeof echarts;
    }
}

window.React = React;
window.ReactDOM = ReactDOM;
window.echarts = echarts;
window.katex = katex as typeof window.katex;
