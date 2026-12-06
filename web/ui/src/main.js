import { render } from 'preact';
import { html } from 'htm/preact';
import { App } from './App.js';
import './styles.css';
import './data-saver.css';
import './applications.css';
import './traffic-history.css';

render(html`<${App} />`, document.getElementById('app'));
