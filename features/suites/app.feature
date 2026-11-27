Feature: app

  The app in app/: UOThree's routing table. Asked a Three.js object type, it answers the kind that type has in a
  scene model, or refuses a type ObjectLoader does not read. tool/src/kinds.mjs reads the same table from the model.

  @UT-01 @build
  Scenario: The app answers a Three.js object type ObjectLoader reads with its kind
    Given the model in app/src/App.lex.tex
    When prism-code check has Lean's kernel prove App.routes_known
    Then kinds 1, 13 and 24 are routed and kind 25 is not
    And prism-code build replays the request Mesh, answered kind 13
    And MeshStandardMaterial is answered material 12, BoxGeometry geometry 3, and mutation reason 3
    And ShaderMaterial is answered carried shader, because a shader is carried, not lifted

  @UT-02 @build @rejects
  Scenario: The app refuses a type ObjectLoader does not read
    Given the model in app/src/App.lex.tex
    When prism-code check has Lean's kernel prove App.refuses_unknown
    Then kind 0, the answer for a type with no kind, is refused, and no kind is both routed and refused
    And prism-code build replays the request MyCustomObject, answered refused three.unknown-type
