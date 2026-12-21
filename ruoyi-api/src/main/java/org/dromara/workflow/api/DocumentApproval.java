package org.dromara.workflow.api;

import java.util.Set;
import java.util.List;

/** Versioned review graph. Engine types never cross the business module boundary. */
public interface DocumentApproval {
    record Binding(String type, int version, String flowCode, long definitionId, String applicationNode,
                   String reviewNode, String path) {
        public String businessKey(long id) { return "doc:" + type + ":" + id; }
    }
    enum Operation { SUBMIT, RETURN, ACCEPT, WITHDRAW, VOID }
    record Request(Binding binding, long id, String number, long actor, Operation operation,
                   String opinion, Set<Long> candidates) {}
    record Ticket(long documentId, int version, String node) {}

    Ticket resolve(String type, long taskId, boolean history, long actor);
    enum Access { UNSTARTED, APPLICATION, REVIEW, RECALL, BLOCKED }
    Access access(Binding binding, long id, long actor);
    java.util.List<Long> assignees(Binding binding, long id);
    void deploy(Binding binding, String title, String reviewLabel);
    void execute(Request command);

    record Level(String name, boolean all, String condition, int group) {}
    record Vertex(String code, int type, String name, int x, int y, boolean all) {}
    record Arc(String from,String to,String label) {}
    record Diagram(List<Vertex> nodes,List<Arc> links) {}
    record Graph(List<Level> levels, boolean allowReturn, boolean canvas, Diagram diagram) {
        public Graph(List<Level> levels,boolean allowReturn,boolean canvas) {
            this(levels,allowReturn,canvas,null);
        }
        public List<Stop> active(List<Stop> stops) {
            if (diagram!=null) return stops.stream().filter(s->s.since()!=null).toList();
            if (stops.isEmpty()) return List.of();
            int group=levels.get(stops.getFirst().index()).group();
            return stops.stream().takeWhile(s->levels.get(s.index()).group()==group).toList();
        }
    }
    record Stop(int index, List<String> pending,Integer since) {
        public Stop(int index,List<String> pending) { this(index,pending,null); }
        public String node() { return "step" + index; }
    }
    void deploy(Binding binding, String title, Graph graph);
    void advance(Request command, Graph graph, List<Stop> before, List<Stop> after);
}
