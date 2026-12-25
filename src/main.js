import { mount } from 'svelte';
import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-600.css';
import './app.css';
import App from './App.svelte';

mount(App, { target: document.getElementById('app') });
