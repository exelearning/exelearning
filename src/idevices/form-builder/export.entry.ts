import { formBuilderRuntime } from './runtime';

Object.assign(window, { $formbuilder: formBuilderRuntime() });
