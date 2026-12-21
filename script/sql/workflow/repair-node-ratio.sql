-- Warm-Flow CLASSICS reads nodeRatio as a string even on terminal nodes.
UPDATE flow_node n JOIN flow_definition d ON d.id=n.definition_id
SET n.node_ratio='0'
WHERE LEFT(d.flow_code,8)='managed_' AND d.model_value='CLASSICS'
  AND n.node_type IN (0,2) AND n.node_ratio IS NULL;
