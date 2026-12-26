import test from 'node:test';
import assert from 'node:assert/strict';
import { domainIssueFor } from '../src/data/domainLibrary.js';

test('extension download CDN hosts use the VS Code extension explanation', () => {
  const exact = domainIssueFor('gallerycdn.vsassets.io');
  const publisherHost = domainIssueFor('MS-AZURETOOLS.GALLERYCDN.VSASSETS.IO');

  assert.equal(exact.id, 'vscode-extension-downloads');
  assert.equal(publisherHost.id, 'vscode-extension-downloads');
});

test('domain family matching does not match lookalike suffixes', () => {
  assert.equal(domainIssueFor('gallerycdn.vsassets.io.attacker.test'), null);
  assert.equal(domainIssueFor('notgallerycdn.vsassets.io'), null);
});

test('the Marketplace host remains an exact registered domain', () => {
  assert.equal(
    domainIssueFor('marketplace.visualstudio.com').id,
    'vscode-extension-updates',
  );
  assert.equal(domainIssueFor('sub.marketplace.visualstudio.com'), null);
});