package org.dromara.erp.center;

import org.dromara.common.core.exception.ServiceException;
import org.dromara.erp.center.ReviewPlan.*;
import org.dromara.workflow.api.DocumentApproval.Stop;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class ReviewPlanTest {
    private static final Step FIRST=new Step("初审",false,"department",List.of(),null);
    private static final Set<String> USERS=Set.of("1","2","3");
    private static final Step JOINT=new Step("联审",true,"fixed",List.of("2","3"),new Guard("qty",">=","3"));

    private AppDefinition plan(Step... steps) {
        return new AppDefinition("申请","",List.of(
            new AppDefinition.Field("qty","数量","number",true,List.of()),
            new AppDefinition.Field("kind","类型","select",true,List.of("A","B"))),
            0,"审批",List.of(),true,true,List.of(steps),null);
    }

    private FlowCanvas.Node node(String id,String kind) {
        return new FlowCanvas.Node(id,kind,50,50,id,false,"fixed",List.of("1"),2,List.of());
    }
    private AppDefinition canvas(FlowCanvas value) {
        return new AppDefinition("申请","",plan(FIRST).fields(),0,"审批",List.of(),true,false,null,value);
    }

    @Test void rejectUnjoinedCyclesAndDisconnectedNodes() {
        var nodes=List.of(node("start","start"),node("a","review"),node("end","end"));
        for(String target:List.of("start","a","end")) {
            var drawing=new FlowCanvas(nodes,List.of(new FlowCanvas.Link("start",target),new FlowCanvas.Link("a","a")));
            assertThrows(ServiceException.class,()->canvas(drawing).validate(null,USERS));
        }
        var broken=new FlowCanvas(List.of(node("start","start"),node("fork","fork"),node("a","review"),
            node("b","review"),node("end","end")),List.of(new FlowCanvas.Link("start","fork"),
            new FlowCanvas.Link("fork","a"),new FlowCanvas.Link("fork","b"),new FlowCanvas.Link("a","end"),
            new FlowCanvas.Link("b","end")));
        assertThrows(ServiceException.class,()->canvas(broken).validate(null,USERS));
    }

    @Test void groupConditionsAndOrderedLeaders() {
        var guarded=new FlowCanvas.Node("check","review",40,90,"复核",false,"fixed",List.of("3"),1,
            List.of(List.of(new Guard("qty",">=","3"),new Guard("kind","=","A")),List.of(new Guard("qty",">=","9"))));
        var drawing=new FlowCanvas(List.of(node("end","end"),guarded,node("org","ladder"),node("start","start")),
            List.of(new FlowCanvas.Link("check","end"),new FlowCanvas.Link("org","check"),new FlowCanvas.Link("start","org")));
        var d=canvas(drawing);
        d.validate(null,USERS);
        var directory=new org.dromara.system.api.ApproverDirectory(){
            public List<Person> eligible(String permission){return List.of();}
            public List<String> departmentPeers(long user){return List.of();}
            public List<String> leaders(long user,int count){return user==99?List.of("1","2"):List.of("1");}
        };
        var skip=drawing.resolve(d,Map.of("qty","3","kind","B"),USERS,directory,99);
        assertEquals(List.of(new Stop(0,List.of("1")),new Stop(1,List.of("2"))),skip.stops());
        assertEquals(3,drawing.resolve(d,Map.of("qty","3","kind","A"),USERS,directory,99).stops().size());
        assertEquals(3,drawing.resolve(d,Map.of("qty","9","kind","B"),USERS,directory,99).stops().size());
        assertThrows(ServiceException.class,()->drawing.resolve(d,Map.of("qty","9","kind","B"),USERS,directory,98));
    }

    @Test void numericBoundaryAndSignatures() {
        var d=plan(FIRST,JOINT);
        d.validate(null,USERS);
        assertEquals(1,ReviewPlan.resolve(d,Map.of("qty","2.999999"),USERS,List.of("1")).stops().size());
        var route=ReviewPlan.resolve(d,Map.of("qty","3.0"),USERS,List.of("1","2","9"));
        assertEquals(new Stop(0,List.of("1","2")),route.current());
        var joint=route.advance(d,"1",true);
        var last=joint.advance(d,"2",true);
        assertEquals(new Stop(1,List.of("3")),last.current());
        assertThrows(ServiceException.class,()->last.advance(d,"2",true));
        assertTrue(last.advance(d,"3",true).stops().isEmpty());
        assertTrue(joint.advance(d,"2",false).stops().isEmpty());
    }

    @Test void guardsCannotBypassAllApprovalsOrReferenceMissingFields() {
        assertThrows(ServiceException.class,()->plan(JOINT).validate(null,USERS));
        for (var guard:List.of(new Guard("missing","=","A"),new Guard("kind","=","C"),new Guard("qty",">=","x"))) {
            var extra=new Step("复核",false,"fixed",List.of("1"),guard);
            assertThrows(ServiceException.class,()->plan(FIRST,extra).validate(null,USERS));
        }
    }

    @Test void exclusiveSelectAndUnavailableSigners() {
        var a=new Step("甲",false,"fixed",List.of("2"),new Guard("kind","=","A"));
        var b=new Step("乙",false,"fixed",List.of("3"),new Guard("kind","!=","A"));
        var d=plan(a,b,FIRST);
        d.validate(null,USERS);
        assertEquals(1,ReviewPlan.resolve(d,Map.of("kind","B"),USERS,List.of("1")).current().index());
        assertThrows(ServiceException.class,()->ReviewPlan.resolve(d,Map.of("kind","A"),USERS,List.of("9")));
        assertThrows(ServiceException.class,()->ReviewPlan.resolve(plan(FIRST,JOINT),Map.of("qty","4"),
            Set.of("1","2"),List.of("1")));
    }

    @Test void countOnlyWholeBranchesAndRejectCrossedJoins() {
        var nodes=new ArrayList<>(List.of(node("start","start"),node("outer","fork"),node("inner","fork"),
            node("a","review"),node("b","review"),node("c","review"),node("d","review"),
            node("e","review"),node("done","join"),node("final","review"),node("end","end"),
            new FlowCanvas.Node("two","join",20,20,"汇聚",false,"fixed",List.of(),1,List.of(),2)));
        var links=new ArrayList<FlowCanvas.Link>();
        for(String path:List.of("start outer inner a b two done final end","inner c two","inner d two","outer e done")) {
            var ids=path.split(" ");
            for(int i=1;i<ids.length;i++)links.add(new FlowCanvas.Link(ids[i-1],ids[i]));
        }
        var drawing=new FlowCanvas(nodes,links,2);
        var d=canvas(drawing);
        d.validate(null,USERS);
        var route=drawing.resolve(d,Map.of(),USERS,null,99);
        var first=route.advance(d,"1",true);
        var second=first.advance(d,"1",true,first.stops().get(1));
        assertTrue(second.closed().isEmpty());
        var third=second.advance(d,"1",true);
        assertEquals(List.of("d"),third.closed());
        assertEquals(2,third.stops().size());
        assertNull(third.stops().getLast().since());
        assertEquals(5,third.advance(d,"1",true).current().index());
        nodes.set(6,new FlowCanvas.Node("d","review",10,20,"d",false,"fixed",List.of("1"),1,
            List.of(List.of(new Guard("qty",">=","5")))));
        nodes.set(5,new FlowCanvas.Node("c","review",10,20,"c",false,"fixed",List.of("1"),1,
            List.of(List.of(new Guard("qty",">=","5")))));
        assertThrows(ServiceException.class,()->drawing.resolve(d,Map.of("qty","2"),USERS,null,99));
        links.set(4,new FlowCanvas.Link("b","done"));
        assertThrows(ServiceException.class,()->d.validate(null,USERS));
    }
}
