Feature: scene

  The Three.js scene lifted into app/src/Scene.lex.tex by uothree. The model holds 10 nodes and
  124 entries; its label is blake3:fe382299fd45b168d9703009a8106f36a96a059ce90cfeef3a587a3e72ee4384.

  @SCN-01 @build
  Scenario: Every node and entry of the lifted scene is well formed
    Given the scene model in app/src/Scene.lex.tex
    When prism-code check has Lean's kernel prove every theorem SCN-01 names
    Then each node's parent comes before it, its references are in range and its matrix is 16 finite numbers or absent
    And each entry names only entries before it, its tag is one of the nine and its number is not NaN
